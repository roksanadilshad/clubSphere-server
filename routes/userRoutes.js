import express from 'express';
import { getAllUsers, updateUserRole, getUserProfile } from '../controllers/userController.js';
import authMiddleware from '../middleware/authMiddleware.js';
import roleMiddleware from '../middleware/roleMiddleware.js';

const router = express.Router();

// GET /api/users - Get all users (admin only)
router.get('/', authMiddleware, roleMiddleware(['admin']), getAllUsers);

// PATCH /api/users/:id/role - Update user role (admin only)
router.patch('/:id/role', authMiddleware, roleMiddleware(['admin']), updateUserRole);

// GET /api/users/profile - Get current user profile
router.get('/profile', authMiddleware, getUserProfile);

export default router;
