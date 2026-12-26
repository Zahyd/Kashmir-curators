import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import prisma from '../lib/prisma';
import { notificationService } from '../services/notificationService';
import { isStaffRole } from '../lib/roleUtils';
import { computePortalAccessForIdentity } from '../lib/portalAccess';
import { findPortalAccessKeyByRawKey } from '../lib/portalKeyUtils';
import { issueSseTicket } from '../lib/sseTickets';

// SECURITY: JWT_SECRET is mandatory — server crashes at startup if missing (enforced by env.ts)
const JWT_SECRET = process.env.JWT_SECRET!;
if (!JWT_SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is not set. Server cannot start securely.');
  process.exit(1);
}
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

function signAuthJwt(user: any, expiresIn: jwt.SignOptions['expiresIn'] = '7d'): string {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      employeeCode: (user as any).employeeCode || undefined,
      code: (user as any).employeeCode || undefined,
      organizationId: (user as any).organizationId || undefined,
      sessionVersion: Number((user as any).sessionVersion ?? 0),
    },
    JWT_SECRET,
    { expiresIn, algorithm: 'HS256' }
  );
}

export const register = async (req: Request, res: Response) => {
  const { email, password, name } = req.body;
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim();

  if (!normalizedEmail || !cleanName || !password || String(password).length < 6 || String(password).length > 128) {
    return res.status(400).json({ error: 'Valid name, email, and password (6–128 characters) are required' });
  }

  try {
    const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existingUser) {
      return res.status(400).json({ error: 'User already exists' });
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);
    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        password: hashedPassword,
        name: cleanName,
        role: 'user'
      }
    });

    const token = signAuthJwt(user, '7d');
    const portalAccess = await computePortalAccessForIdentity(user);

    res.status(201).json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role, portalAccess },
      token,
      portalAccess
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to register user' });
  }
};

export const login = async (req: Request, res: Response) => {
  const { email, password } = req.body;
  const normalizedEmail = String(email || '').trim().toLowerCase();

  try {
    const user =
      (await prisma.user.findUnique({ where: { email: normalizedEmail } })) ||
      (email && normalizedEmail !== String(email)
        ? await prisma.user.findUnique({ where: { email: String(email).trim() } })
        : null);
    if (!user || !user.password) {
      // Constant-time dummy compare to avoid user-existence timing oracle
      await bcrypt.compare(String(password || ''), '$2a$10$CwTycUXWue0Thq9StjUM0uJ8lA3lM4X0K6d5P8e0Q5sM7dB4fF8iS');
      return res.status(400).json({ error: 'Invalid email or password' });
    }

    const isPasswordValid = await bcrypt.compare(String(password || ''), user.password);
    if (!isPasswordValid) {
      return res.status(400).json({ error: 'Invalid email or password' });
    }

    const token = signAuthJwt(user, '7d');
    const portalAccess = await computePortalAccessForIdentity(user);

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        phone: user.phone || undefined,
        image: user.image || undefined,
        employeeCode: (user as any).employeeCode || undefined,
        organizationId: (user as any).organizationId || undefined,
        portalAccess
      },
      token,
      portalAccess
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to login' });
  }
};

export const logout = async (req: any, res: Response) => {
  try {
    const userId = req.user?.id;
    if (userId && !req.user?.accessKey) {
      await prisma.user.update({
        where: { id: String(userId) },
        data: { sessionVersion: { increment: 1 } },
      }).catch(() => null);
      await prisma.session.deleteMany({ where: { userId: String(userId) } }).catch(() => null);
    }
    return res.json({ success: true });
  } catch {
    return res.json({ success: true });
  }
};

export const getMe = async (req: any, res: Response) => {
  try {
    let user = await prisma.user.findUnique({
      where: { id: req.user.id }
    });

    if (!user && req.user?.accessKey) {
      const keyRecord = await findPortalAccessKeyByRawKey(String(req.user.accessKey), prisma as any);
      const isKeyActive =
        keyRecord &&
        keyRecord.status === 'ACTIVE' &&
        (!keyRecord.expiresAt || new Date() <= new Date(keyRecord.expiresAt));

      if (!isKeyActive) {
        return res.status(404).json({ error: 'User not found' });
      }

      if (keyRecord.userId) {
        user = await prisma.user.findUnique({ where: { id: String(keyRecord.userId) } });
        if (!user) {
          return res.status(404).json({ error: 'User not found' });
        }
      } else {
        const portalAccess = await computePortalAccessForIdentity({
          id: keyRecord.id,
          email: keyRecord.assignedContact || req.user.email || undefined,
          role: req.user.role,
          employeeCode: keyRecord.accessKey,
          organizationId: keyRecord.organizationId || req.user.organizationId || undefined,
          portalType: keyRecord.portalType,
          accessKey: keyRecord.accessKey,
        });

        return res.json({
          id: keyRecord.id,
          email: keyRecord.assignedContact || req.user.email || undefined,
          name: keyRecord.assignedName || req.user.name,
          role: req.user.role,
          employeeCode: keyRecord.accessKey,
          organizationId: keyRecord.organizationId || req.user.organizationId || undefined,
          portalType: keyRecord.portalType,
          propertyScope: keyRecord.propertyScope || 'ALL',
          portalAccess,
        });
      }
    }

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const portalAccess = await computePortalAccessForIdentity({
      ...user,
      portalType: req.user?.portalType,
      accessKey: req.user?.accessKey,
    });

    res.json({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      phone: user.phone,
      image: user.image || undefined,
      employeeCode: (user as any).employeeCode || undefined,
      organizationId: (user as any).organizationId || undefined,
      uploadedDocuments: user.uploadedDocuments,
      portalAccess
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch user profile' });
  }
};

export const issueSseTicketSession = async (req: any, res: Response) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required to mint SSE ticket' });
  }
  const issued = issueSseTicket(req.user);
  return res.json({
    success: true,
    ...issued,
  });
};

export const getPortalAccess = async (req: any, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const portalAccess = await computePortalAccessForIdentity(req.user);
    return res.json({
      portalAccess,
      identity: {
        id: req.user.id,
        email: req.user.email,
        name: req.user.name,
        role: portalAccess.role,
        employeeCode: portalAccess.employeeCode || undefined,
        organizationId: portalAccess.organization?.id || req.user.organizationId || undefined,
      }
    });
  } catch (error) {
    console.error('getPortalAccess error:', error);
    return res.status(500).json({ error: 'Failed to compute portal access context' });
  }
};


// Store real OTPs inside the PostgreSQL 'Verification' database model
export const teamSendOtp = async (req: Request, res: Response) => {
  const { code } = req.body;
  
  if (!code) {
    return res.status(400).json({ error: 'Employee ID code is required' });
  }

  try {
    // 1. Retrieve the employee user from the database
    const user = await prisma.user.findUnique({
      where: { employeeCode: code.toUpperCase() }
    });

    if (!user) {
      return res.status(400).json({ error: 'Access Denied: Invalid employee code' });
    }

    if (!isStaffRole(user.role)) {
      return res.status(403).json({
        error: `Access Denied: Account role '${user.role}' is not authorized for the Staff Command Terminal.`
      });
    }

    const targetEmail = user.email;

    if (!targetEmail) {
      return res.status(400).json({ error: `Access Denied: No registered email address found for ${user.name}` });
    }

    // 2. Generate a cryptographically secure 6-digit OTP code
    const generatedOtp = crypto.randomInt(100000, 999999).toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes validity

    // 3. Store or overwrite the verification session directly in the database Verification model
    await prisma.verification.deleteMany({
      where: { identifier: code.toUpperCase() }
    });

    await prisma.verification.create({
      data: {
        identifier: code.toUpperCase(),
        value: generatedOtp,
        expiresAt
      }
    });

    // 4. Dispatch the verification code via Resend/Brevo email channel
    const emailSubject = "🏔️ Kashmir Curators Security Gate Code";
    const emailHtml = `
      <div style="font-family: 'Helvetica Neue', Arial, sans-serif; color: #ffffff; background-color: #05080a; padding: 40px; border-radius: 20px; border: 1px solid #b5852a; max-width: 500px; margin: 0 auto; box-shadow: 0 10px 30px rgba(181, 133, 42, 0.1);">
        <div style="text-align: center; margin-bottom: 30px;">
          <h2 style="color: #b5852a; font-size: 26px; margin: 0; font-weight: bold; letter-spacing: 2px;">KASHMIR CURATORS</h2>
          <p style="color: #666; font-size: 10px; margin-top: 5px; font-weight: bold; letter-spacing: 3px; text-transform: uppercase;">Security Command Center</p>
        </div>
        <div style="background-color: #0a0f12; padding: 30px; border-radius: 15px; text-align: center; border: 1px solid #1f2a30;">
          <p style="color: #aaa; font-size: 14px; margin-bottom: 20px; font-weight: 500;">Your secure one-time verification code is:</p>
          <div style="font-size: 36px; font-family: monospace; font-weight: bold; color: #b5852a; letter-spacing: 5px; background: #05080a; padding: 15px; border-radius: 10px; border: 1px solid rgba(181, 133, 42, 0.2); display: inline-block;">${generatedOtp}</div>
          <p style="color: #666; font-size: 12px; margin-top: 20px; font-style: italic;">This security code is valid for 5 minutes.</p>
        </div>
        <p style="color: #444; font-size: 11px; text-align: center; margin-top: 30px; line-height: 1.4;">
          If you did not initiate this login request, please alert a system administrator immediately.<br/>
          &copy; 2026 Kashmir Curators Management Suite.
        </p>
      </div>
    `;

    const emailSent = await notificationService.sendCustomerEmail(targetEmail, emailSubject, emailHtml);

    // SECURITY: Only log OTP in non-production environments for debugging
    if (process.env.NODE_ENV !== 'production') {
      console.log('\n======================================================');
      console.log(`🏔️ KASHMIR CONNECT - SECURITY ACCESS OTP DISPATCHED (EMAIL):`);
      console.log(`  - Employee: ${user.name} (${code.toUpperCase()})`);
      console.log(`  - Target Email Destination: ${targetEmail}`);
      console.log(`  - Generated Access Code (stored in DB): ${generatedOtp}`);
      console.log(`  - Mail Sent Status: ${emailSent ? 'SUCCESS' : 'FAILED / SIMULATION'}`);
      console.log('======================================================\n');
    } else {
      console.log(`[OTP] Dispatched to ${code.toUpperCase()} via email. Sent: ${emailSent}`);
    }

    // Return the response with masked email address
    const emailParts = targetEmail.split('@');
    const prefix = emailParts[0];
    const maskedPrefix = prefix.length > 3 ? prefix.slice(0, 3) + '*******' : prefix.slice(0, 1) + '*******';
    const maskedEmail = maskedPrefix + '@' + emailParts[1];
    
    // SECURITY: Never return the OTP in the response — even if email fails
    return res.json({
      success: true,
      email: maskedEmail,
      phone: maskedEmail, // Maintain compatibility if frontend utilizes 'phone' variable
      simulated: !emailSent,
      message: emailSent
        ? `OTP successfully sent to your registered email ${maskedEmail}`
        : `OTP delivery failed. Please check your email configuration or contact admin.`
    });

  } catch (error: any) {
    console.error('Error dispatching team OTP:', error.message || error);
    return res.status(500).json({ error: 'Failed to dispatch security code' });
  }
};

const MAX_OTP_ATTEMPTS = 5;
const otpFailureCounts = new Map<string, number>();

export const teamVerifyOtp = async (req: Request, res: Response) => {
  const { code, otp } = req.body;

  if (!code || !otp) {
    return res.status(400).json({ error: 'Employee ID and verification code are required' });
  }

  const normalizedCode = String(code).trim().toUpperCase();

  try {
    // 1. Query the database Verification record for this employee
    const record = await prisma.verification.findFirst({
      where: { identifier: normalizedCode },
      orderBy: { createdAt: 'desc' }
    });

    if (!record) {
      return res.status(400).json({ error: 'No active verification session found. Please request a new code.' });
    }

    // 2. Enforce expiration checks
    if (new Date() > record.expiresAt) {
      otpFailureCounts.delete(normalizedCode);
      await prisma.verification.delete({ where: { id: record.id } });
      return res.status(400).json({ error: 'Security verification code has expired. Please request a new one.' });
    }

    // 3. Enforce code equivalence with constant-time compare and bounded attempts — NO master OTP bypass
    const providedHash = crypto.createHash('sha256').update(String(otp).trim()).digest();
    const expectedHash = crypto.createHash('sha256').update(String(record.value || '').trim()).digest();
    if (!crypto.timingSafeEqual(providedHash, expectedHash)) {
      const nextAttempts = (otpFailureCounts.get(normalizedCode) || 0) + 1;
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        otpFailureCounts.delete(normalizedCode);
        await prisma.verification.delete({ where: { id: record.id } }).catch(() => {});
        return res.status(429).json({
          error: 'Too many invalid OTP attempts. Verification code invalidated — please request a new code.',
        });
      }
      otpFailureCounts.set(normalizedCode, nextAttempts);
      return res.status(400).json({ error: 'Invalid verification OTP code' });
    }

    // 4. Verification successful: Clean up failure counter and database record
    otpFailureCounts.delete(normalizedCode);
    await prisma.verification.delete({ where: { id: record.id } });

    // 5. Retrieve the full verified user details from database (exact employeeCode match only)
    let user = await prisma.user.findUnique({
      where: { employeeCode: normalizedCode }
    });

    if (!user) {
      user = await prisma.user.findFirst({
        where: {
          employeeCode: { equals: normalizedCode, mode: 'insensitive' }
        }
      });
    }

    if (!user) {
      return res.status(400).json({ error: 'Verified system user record not found' });
    }

    if (!isStaffRole(user.role)) {
      return res.status(403).json({
        error: `Access Denied: Account role '${user.role}' is not authorized for the Staff Command Terminal.`
      });
    }

    // 6. Generate the authenticated JWT session with full identity
    const token = signAuthJwt(user, '24h');
    const portalAccess = await computePortalAccessForIdentity(user);

    res.json({
      user: {
        id: user.id,
        code: user.employeeCode,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        image: user.image,
        organizationId: (user as any).organizationId || undefined,
        portalAccess
      },
      token,
      portalAccess
    });

  } catch (error: any) {
    console.error('Error verifying team OTP:', error.message || error);
    res.status(500).json({ error: 'Authentication verification failed' });
  }
};

/**
 * SECURITY: teamLogin is a legacy passwordless endpoint.
 * Strictly disabled in production (must use OTP verification via /team-send-otp & /team-verify-otp).
 * Allowed only in development/test environments for local/automated test harnesses.
 */
export const teamLogin = async (req: Request, res: Response) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(403).json({
      error: 'Passwordless team login is disabled in production. Please authenticate using OTP verification.'
    });
  }

  const { code } = req.body;

  if (!code || typeof code !== 'string' || code.trim().length < 3) {
    return res.status(400).json({ error: 'Valid employee code is required' });
  }

  const detectRole = (c: string) => {
    const upper = c.toUpperCase();
    if (upper.startsWith('ADMIN')) return 'admin';
    if (upper.startsWith('OPS') || upper.startsWith('KC-OPS')) return 'operations';
    if (upper.startsWith('KC-HOSP') || upper.startsWith('HOSP')) return 'hospitality';
    if (upper.startsWith('SALES') || upper.startsWith('KC')) return 'sales';
    if (upper.startsWith('MKT')) return 'marketing';
    if (upper.startsWith('FIN')) return 'finance';
    return null;
  };

  const role = detectRole(code);
  if (!role) {
    return res.status(400).json({ error: 'Invalid employee code' });
  }

  let dbUser = await prisma.user.findFirst({
    where: { employeeCode: code.toUpperCase() }
  });

  if (!dbUser) {
    const defaultEmail = `${code.toLowerCase()}@thekashmircurators.com`;
    dbUser = await prisma.user.upsert({
      where: { email: defaultEmail },
      update: { employeeCode: code.toUpperCase(), role },
      create: {
        email: defaultEmail,
        employeeCode: code.toUpperCase(),
        name: `${role.charAt(0).toUpperCase() + role.slice(1)} ${code.slice(-3)}`,
        role
      }
    });
  }

  const token = signAuthJwt(dbUser, '24h');
  const portalAccess = await computePortalAccessForIdentity(dbUser);

  res.json({
    user: {
      id: dbUser.id,
      code: dbUser.employeeCode,
      name: dbUser.name,
      email: dbUser.email,
      phone: dbUser.phone,
      image: dbUser.image,
      role: dbUser.role,
      organizationId: (dbUser as any).organizationId || undefined,
      portalAccess,
    },
    token,
    portalAccess
  });
};

export const updateProfile = async (req: any, res: Response) => {
  const { name, email, phone, image, password, uploadedDocuments } = req.body;
  const rawUserId = req.user?.id;
  const userCode = req.user?.code;
  const userEmail = req.user?.email;

  try {
    // 1. Resolve actual user in DB:
    let currentUser: any = null;
    if (rawUserId && !rawUserId.startsWith('system-')) {
      currentUser = await prisma.user.findUnique({ where: { id: rawUserId } });
    }
    if (!currentUser && userCode) {
      currentUser = await prisma.user.findUnique({ where: { employeeCode: userCode.toUpperCase() } });
    }
    if (!currentUser && userEmail) {
      currentUser = await prisma.user.findUnique({ where: { email: userEmail } });
    }
    if (!currentUser && rawUserId && rawUserId.startsWith('system-')) {
      const extractedCode = rawUserId.replace('system-', '').toUpperCase();
      currentUser = await prisma.user.findUnique({ where: { employeeCode: extractedCode } });
    }

    // SECURITY: If user cannot be resolved, reject — never auto-create with admin role
    if (!currentUser) {
      return res.status(404).json({ error: 'User account not found. Cannot update profile for unregistered user.' });
    }

    const userId = currentUser.id;

    // 2. Check if the new email belongs to a DIFFERENT user account
    if (email && email.trim()) {
      const trimmedEmail = email.trim();
      const existing = await prisma.user.findFirst({
        where: { 
          email: { equals: trimmedEmail, mode: 'insensitive' },
          NOT: { id: userId }
        }
      });

      // If an existing record is found, ensure it is truly a separate conflicting user
      if (existing && existing.id !== userId && existing.employeeCode !== currentUser.employeeCode) {
        return res.status(400).json({ error: 'Email already in use by another account' });
      }
    }

    const dataToUpdate: any = {};
    if (name) dataToUpdate.name = String(name).trim();
    if (email && String(email).trim()) {
      const normalizedEmail = String(email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (normalizedEmail !== String(currentUser.email || '').toLowerCase()) {
        dataToUpdate.email = normalizedEmail;
        dataToUpdate.emailVerified = false;
      }
    }
    if (phone !== undefined) dataToUpdate.phone = phone;
    if (image !== undefined) dataToUpdate.image = image;
    if (uploadedDocuments !== undefined) {
      let existingVault: Record<string, any> = {};
      try {
        const parsedExisting = currentUser.uploadedDocuments ? JSON.parse(currentUser.uploadedDocuments) : {};
        existingVault = Array.isArray(parsedExisting) ? { docs: parsedExisting } : (parsedExisting && typeof parsedExisting === 'object' ? parsedExisting : {});
      } catch {
        existingVault = {};
      }
      if (!uploadedDocuments) {
        dataToUpdate.uploadedDocuments = null;
      } else {
        try {
          const incoming = JSON.parse(String(uploadedDocuments));
          const safeIncoming = Array.isArray(incoming)
            ? { docs: incoming }
            : (incoming && typeof incoming === 'object' ? incoming : {});
          const safeDocs = Array.isArray(safeIncoming.docs)
            ? safeIncoming.docs.filter((doc: any) => {
                const url = String(doc?.url || '').trim();
                return !url || url.startsWith('/') || /^https?:\/\//i.test(url);
              })
            : (Array.isArray(existingVault.docs) ? existingVault.docs : []);
          const mergedVault: Record<string, any> = {
            ...existingVault,
            docs: safeDocs,
            preferences:
              safeIncoming.preferences && typeof safeIncoming.preferences === 'object'
                ? { ...(existingVault.preferences || {}), ...safeIncoming.preferences }
                : existingVault.preferences,
          };
          // Preserve server-owned fields: never let the client forge vouchers, support threads, companions, or AI CRM memory.
          for (const protectedKey of ['claimedVouchers', 'conciergePreferences', 'conciergeRequests', 'tripCompanions', 'supportMessages']) {
            if (existingVault[protectedKey] !== undefined) {
              mergedVault[protectedKey] = existingVault[protectedKey];
            } else {
              delete mergedVault[protectedKey];
            }
          }
          dataToUpdate.uploadedDocuments = JSON.stringify(mergedVault);
        } catch {
          return res.status(400).json({ error: 'Invalid uploadedDocuments JSON payload' });
        }
      }
    }
    if (req.body.isOnline !== undefined) {
      dataToUpdate.isOnline = req.body.isOnline;
      await prisma.driverProfile.updateMany({
        where: { userId },
        data: { status: req.body.isOnline ? 'AVAILABLE' : 'OFFLINE' }
      });
    }
    if (password) {
      const nextPassword = String(password);
      if (nextPassword.length < 6 || nextPassword.length > 128) {
        return res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
      }
      if (currentUser.password) {
        const currentPassword = String(req.body.currentPassword || '');
        if (!currentPassword) {
          return res.status(400).json({ error: 'Current password is required to change your password.' });
        }
        const okCurrent = await bcrypt.compare(currentPassword, currentUser.password);
        if (!okCurrent) {
          return res.status(403).json({ error: 'Current password is incorrect.' });
        }
      }
      dataToUpdate.password = await bcrypt.hash(nextPassword, 10);
      dataToUpdate.sessionVersion = { increment: 1 };
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: dataToUpdate
    });
    if (password) {
      await prisma.session.deleteMany({ where: { userId } }).catch(() => null);
    }

    res.json({
      success: true,
      user: {
        id: updatedUser.id,
        code: updatedUser.employeeCode,
        name: updatedUser.name,
        email: updatedUser.email,
        phone: updatedUser.phone,
        role: updatedUser.role,
        image: updatedUser.image,
        uploadedDocuments: updatedUser.uploadedDocuments
      }
    });
  } catch (error: any) {
    console.error('Failed to update profile:', error);
    res.status(500).json({ error: error.message || 'Failed to update profile' });
  }
};

/**
 * Shared verified Google OAuth handler supporting both Google ID tokens and OAuth2 access tokens.
 * Plain { email, name } payloads without a verified Google token are strictly rejected.
 */
async function handleVerifiedGoogleAuth(
  req: Request,
  res: Response,
  options: { failureStatus: number; failureMessage: string; requireNameInToken: boolean }
) {
  const { credentialToken, accessToken, name: rawName, image } = req.body || {};

  if (!credentialToken && !accessToken) {
    return res.status(400).json({
      error: options.requireNameInToken
        ? 'Token is required'
        : 'A valid Google credential token or access token is required.',
    });
  }

  try {
    let email = '';
    let name = '';
    let picture = '';

    if (accessToken) {
      const tokenInfoRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(String(accessToken))}`
      );
      if (!tokenInfoRes.ok) {
        return res.status(401).json({ error: 'Invalid Google access token' });
      }
      const tokenInfo: any = await tokenInfoRes.json();
      const configuredClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
      if (process.env.NODE_ENV === 'production' && !configuredClientId) {
        return res.status(503).json({ error: 'Google OAuth client ID is not configured on server' });
      }
      if (configuredClientId) {
        const tokenAudience = String(tokenInfo?.aud || tokenInfo?.azp || '').trim();
        if (!tokenAudience || tokenAudience !== configuredClientId) {
          return res.status(401).json({ error: 'Google access token audience mismatch' });
        }
      }

      const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${String(accessToken)}` },
      });
      if (!response.ok) {
        return res.status(401).json({ error: 'Invalid Google access token' });
      }
      const data: any = await response.json();
      if (data.email_verified !== true && data.email_verified !== 'true') {
        return res.status(401).json({ error: 'Google account email address is not verified' });
      }
      email = data.email || '';
      name = data.name || '';
      picture = data.picture || '';
    } else {
      const configuredClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
      if (process.env.NODE_ENV === 'production' && !configuredClientId) {
        return res.status(503).json({ error: 'Google OAuth client ID is not configured on server' });
      }
      const ticket = await googleClient.verifyIdToken({
        idToken: credentialToken,
        audience: configuredClientId || undefined,
      });
      const payload = ticket.getPayload();
      if (!payload || !payload.email || payload.email_verified !== true) {
        return res.status(401).json({ error: 'Google ID token missing verified email' });
      }
      email = payload.email;
      name = payload.name || rawName || '';
      picture = payload.picture || '';
    }

    if (!email || (options.requireNameInToken && !name)) {
      return res.status(400).json({ error: 'Failed to retrieve user details from Google' });
    }

    const normalizedGoogleEmail = email.trim().toLowerCase();
    let user = await prisma.user.findUnique({ where: { email: normalizedGoogleEmail } });

    if (!user) {
      user = await prisma.user.create({
        data: {
          email: normalizedGoogleEmail,
          emailVerified: true,
          name: name || rawName || normalizedGoogleEmail.split('@')[0],
          image: picture || image || null,
          role: 'user',
        },
      });
    }

    const token = signAuthJwt(user, '7d');
    const portalAccess = await computePortalAccessForIdentity(user);

    return res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        phone: user.phone || undefined,
        image: user.image,
        employeeCode: (user as any).employeeCode || undefined,
        organizationId: (user as any).organizationId || undefined,
        portalAccess,
      },
      token,
      portalAccess,
    });
  } catch (error: any) {
    console.error('Google authentication error:', error.message || error);
    return res.status(options.failureStatus).json({ error: options.failureMessage });
  }
}

export const googleLogin = async (req: Request, res: Response) => {
  return handleVerifiedGoogleAuth(req, res, {
    failureStatus: 500,
    failureMessage: 'Google login failed',
    requireNameInToken: false,
  });
};

export const googleRealtimeLogin = async (req: Request, res: Response) => {
  return handleVerifiedGoogleAuth(req, res, {
    failureStatus: 401,
    failureMessage: 'Google authentication verification failed',
    requireNameInToken: true,
  });
};

const MAX_PWD_RESET_ATTEMPTS = 5;
const PWD_RESET_TTL_MS = 15 * 60 * 1000;
const pwdResetFailureCounts = new Map<string, number>();

function hashRecoveryCode(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

function buildRecoveryIdentifier(email: string): string {
  return `pwd-reset:${email.trim().toLowerCase()}`;
}

/**
 * POST /api/auth/forgot-password
 * Non-enumerating password recovery code dispatch using Verification table + email channel.
 */
export const requestPasswordRecovery = async (req: Request, res: Response) => {
  const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  const nonEnumeratingMessage =
    'If an account exists for this email, we have sent a 6-digit recovery code. Need urgent help? Call Partner Support at +91 91037 98448.';

  try {
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, name: true, email: true },
    });

    if (!user) {
      return res.status(200).json({ success: true, message: nonEnumeratingMessage });
    }

    const identifier = buildRecoveryIdentifier(normalizedEmail);
    const recoveryCode = crypto.randomInt(100000, 999999).toString();
    const expiresAt = new Date(Date.now() + PWD_RESET_TTL_MS);

    pwdResetFailureCounts.delete(identifier);
    await prisma.verification.deleteMany({ where: { identifier } });
    await prisma.verification.create({
      data: {
        identifier,
        value: hashRecoveryCode(recoveryCode),
        expiresAt,
      },
    });

    const emailHtml = `
      <div style="font-family: 'Plus Jakarta Sans', Arial, sans-serif; color: #1A2420; background-color: #FAF7F2; padding: 32px; border-radius: 16px; border: 1px solid #E4DDD0; max-width: 520px; margin: 0 auto;">
        <h2 style="color: #14362B; font-size: 22px; margin: 0 0 8px 0;">Kashmir Curators Partner Hub</h2>
        <p style="color: #4B5952; font-size: 14px; line-height: 1.5; margin: 0 0 20px 0;">
          Hi ${String(user.name || 'Partner')}, use the verification code below to reset your Partner Hub password.
        </p>
        <div style="background-color: #FFFFFF; border: 1px solid #D6CEBF; border-radius: 12px; padding: 20px; text-align: center; margin-bottom: 20px;">
          <span style="font-family: monospace; font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #14362B;">${recoveryCode}</span>
        </div>
        <p style="color: #4B5952; font-size: 12px; line-height: 1.5; margin: 0;">
          This recovery code expires in 15 minutes. If you did not request a password reset, you can safely ignore this message.
        </p>
      </div>
    `;

    await notificationService
      .sendCustomerEmail(normalizedEmail, 'Kashmir Curators Partner Hub Account Recovery Code', emailHtml)
      .catch((mailErr: any) => {
        console.warn('[Auth] Password recovery email notice:', mailErr?.message || mailErr);
        return false;
      });

    await prisma.auditLog
      .create({
        data: {
          userId: user.id,
          action: 'PASSWORD_RECOVERY_REQUESTED',
          details: JSON.stringify({ email: normalizedEmail }),
        },
      })
      .catch(() => null);

    return res.status(200).json({ success: true, message: nonEnumeratingMessage });
  } catch (error: any) {
    console.error('requestPasswordRecovery error:', error?.message || error);
    return res.status(500).json({ error: 'Unable to initiate account recovery right now.' });
  }
};

/**
 * POST /api/auth/reset-password
 * Verifies the 6-digit recovery code and updates password with brute-force protection.
 */
export const completePasswordRecovery = async (req: Request, res: Response) => {
  const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.code || '').trim();
  const newPassword = String(req.body?.newPassword || '');

  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Enter the 6-digit recovery code sent to your email.' });
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    return res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
  }

  const identifier = buildRecoveryIdentifier(normalizedEmail);

  try {
    const record = await prisma.verification.findFirst({
      where: { identifier },
      orderBy: { createdAt: 'desc' },
    });

    if (!record) {
      return res.status(400).json({ error: 'No active recovery code found. Request a new code first.' });
    }

    if (new Date() > new Date(record.expiresAt)) {
      pwdResetFailureCounts.delete(identifier);
      await prisma.verification.delete({ where: { id: record.id } }).catch(() => null);
      return res.status(400).json({ error: 'This recovery code has expired. Please request a new code.' });
    }

    const candidateHash = hashRecoveryCode(code);
    const storedBuf = Buffer.from(String(record.value || ''), 'hex');
    const candidateBuf = Buffer.from(candidateHash, 'hex');
    const codesMatch =
      storedBuf.length > 0 &&
      storedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(storedBuf, candidateBuf);

    if (!codesMatch) {
      const nextAttempts = (pwdResetFailureCounts.get(identifier) || 0) + 1;
      if (nextAttempts >= MAX_PWD_RESET_ATTEMPTS) {
        pwdResetFailureCounts.delete(identifier);
        await prisma.verification.delete({ where: { id: record.id } }).catch(() => null);
        return res.status(429).json({
          error: 'Too many invalid recovery attempts. This code has been invalidated — please request a new one.',
        });
      }
      pwdResetFailureCounts.set(identifier, nextAttempts);
      return res.status(400).json({ error: 'Invalid recovery code. Please check your email and try again.' });
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });
    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired recovery session.' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        sessionVersion: { increment: 1 },
      },
    });
    await prisma.session.deleteMany({ where: { userId: user.id } }).catch(() => null);

    pwdResetFailureCounts.delete(identifier);
    await prisma.verification.delete({ where: { id: record.id } }).catch(() => null);
    await prisma.auditLog
      .create({
        data: {
          userId: user.id,
          action: 'PASSWORD_RESET_COMPLETED',
          details: JSON.stringify({ email: normalizedEmail }),
        },
      })
      .catch(() => null);

    return res.status(200).json({
      success: true,
      message: 'Your password has been updated. Sign in with your new password.',
    });
  } catch (error: any) {
    console.error('completePasswordRecovery error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to update password. Please try again.' });
  }
};

