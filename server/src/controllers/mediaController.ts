import { Request, Response } from 'express';
import { v2 as cloudinary } from 'cloudinary';
import { CloudinaryStorage } from 'multer-storage-cloudinary';
import multer from 'multer';
import prisma from '../lib/prisma';
import dotenv from 'dotenv';

dotenv.config();

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Configure Multer with Cloudinary Storage
const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: 'kashmir-connect',
    allowed_formats: ['jpg', 'png', 'jpeg', 'webp', 'pdf', 'docx'],
  } as any,
});

const ALLOWED_MEDIA_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export const upload = multer({
  storage: storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MEDIA_MIME_TYPES.has(file.mimetype)) {
      cb(new Error('Unsupported media MIME type'));
      return;
    }
    cb(null, true);
  },
});

export const uploadMedia = async (req: Request, res: Response) => {
  try {
    // Check for Cloudinary config
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      console.error('[MediaController] Missing Cloudinary environment variables');
      return res.status(500).json({ error: 'Cloudinary is not configured on the server' });
    }

    if (!req.file) {
      console.warn('[MediaController] Upload attempt with no file');
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const file = req.file as any;
    console.log('[MediaController] Received file:', file.originalname, 'Size:', file.size);
    
    // Save to database
    const media = await prisma.media.create({
      data: {
        filename: file.filename || `file-${Date.now()}`,
        originalName: file.originalname,
        url: file.path,
        size: file.size,
        mimeType: file.mimetype,
        publicId: file.filename,
      },
    });

    console.log('[MediaController] Successfully saved to DB:', media.id);
    res.status(201).json(media);
  } catch (error: any) {
    console.error('[MediaController] Upload or DB Save error:', {
      message: error.message,
      stack: error.stack,
      error
    });
    res.status(500).json({ 
      error: 'Internal server error during upload',
      details: error.message 
    });
  }
};

export const getMedia = async (req: Request, res: Response) => {
  try {
    const media = await prisma.media.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json(media);
  } catch (error) {
    console.error('[MediaController] Fetch error:', error);
    res.status(500).json({ error: 'Failed to fetch media' });
  }
};

export const deleteMedia = async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const authUser = (req as any).user;
    const role = String(authUser?.role || '').toLowerCase();
    const isStaff = ['admin', 'operations', 'marketing', 'sales'].includes(role);

    const media = await prisma.media.findUnique({ where: { id } });
    if (!media) {
      return res.status(404).json({ error: 'Media not found' });
    }

    if (!isStaff) {
      if (!authUser?.id) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const owner = await prisma.user.findUnique({
        where: { id: String(authUser.id) },
        select: { uploadedDocuments: true },
      });
      const docsRaw = String(owner?.uploadedDocuments || '');
      const ownsMedia = Boolean(docsRaw && (docsRaw.includes(media.id) || docsRaw.includes(media.url)));
      if (!ownsMedia) {
        return res.status(403).json({ error: 'You do not have permission to delete this media item.' });
      }
    }

    // Delete from Cloudinary
    if (media.publicId) {
      await cloudinary.uploader.destroy(media.publicId);
    }

    // Delete from database
    await prisma.media.delete({ where: { id } });

    res.status(204).send();
  } catch (error) {
    console.error('[MediaController] Delete error:', error);
    res.status(500).json({ error: 'Failed to delete media' });
  }
};
