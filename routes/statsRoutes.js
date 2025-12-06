import express from 'express';
import { getAdminStats, getManagerStats, getMemberStats } from '../controllers/statsController.js';
import authMiddleware from '../middleware/authMiddleware.js';
import roleMiddleware from '../middleware/roleMiddleware.js';

const router = express.Router();

// GET /api/stats/admin - Get admin statistics (admin only)
router.get('/admin', authMiddleware, roleMiddleware(['admin']), getAdminStats);

// GET /api/stats/manager - Get club manager statistics (club manager only)
router.get('/manager', authMiddleware, roleMiddleware(['clubManager']), getManagerStats);

// GET /api/stats/member - Get member statistics (any authenticated user)
router.get('/member', authMiddleware, getMemberStats);

export default router;
