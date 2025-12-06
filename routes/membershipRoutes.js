import express from 'express';
import {
  getAllMemberships,
  createMembership,
  updateMembership,
  getMyClubs
} from '../controllers/membershipController.js';
import authMiddleware from '../middleware/authMiddleware.js';
import roleMiddleware from '../middleware/roleMiddleware.js';

const router = express.Router();

// GET /api/memberships/my-clubs - Get user's clubs (must be before /:id route)
router.get('/my-clubs', authMiddleware, getMyClubs);

// GET /api/memberships - Get all memberships with filters
router.get('/', authMiddleware, getAllMemberships);

// POST /api/memberships - Create new membership
router.post('/', authMiddleware, createMembership);

// PATCH /api/memberships/:id - Update membership status (manager or admin)
router.patch('/:id', authMiddleware, updateMembership);

export default router;
