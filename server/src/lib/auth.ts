import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import prisma from './prisma';

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:5000',
  trustedOrigins: [
    'https://kashmir-curators.vercel.app',
    'https://kashmircurators.com',
    'https://www.kashmircurators.com',
    'https://thekashmircurators.com',
    'http://localhost:5173',
    'http://localhost:8080',
    'http://localhost:3000',
    'http://localhost:5000',
    ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : []),
    ...(process.env.RENDER_EXTERNAL_URL ? [process.env.RENDER_EXTERNAL_URL] : ['https://kashmir-curators-api.onrender.com'])
  ],
  secret: process.env.BETTER_AUTH_SECRET || process.env.JWT_SECRET!,
  database: prismaAdapter(prisma, {
    provider: 'postgresql'
  }),
  emailAndPassword: {
    enabled: true,
  },
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID || '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    }
  },
  // Map custom fields from our existing User schema; prevent client self-assignment on signup/update.
  user: {
    additionalFields: {
      role: { type: 'string', defaultValue: 'user', input: false },
      phone: { type: 'string', input: false },
      isOnline: { type: 'boolean', defaultValue: false, input: false }
    }
  }
});
