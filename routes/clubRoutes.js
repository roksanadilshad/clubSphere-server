import express from 'express';
import {
  getAllClubs,
  getClubById,
  createClub,
  updateClub,
  updateClubStatus,
  deleteClub,
  getClubMembers,
  getClubEvents
} from '../controllers/clubController.js';
import authMiddleware from '../middleware/authMiddleware.js';
import roleMiddleware from '../middleware/roleMiddleware.js';

const router = express.Router();

// GET /api/clubs - Get all clubs with search, filter, and sort
// Public route, but behavior changes based on authentication
router.get('/', (req, res, next) => {
  // Try to authenticate, but don't fail if no token
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authMiddleware(req, res, next);
  }
  next();
}, getAllClubs);

// GET /api/clubs/:id - Get club by ID
// Public route, but behavior changes based on authentication
router.get('/:id', (req, res, next) => {
  // Try to authenticate, but don't fail if no token
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authMiddleware(req, res, next);
  }
  next();
}, getClubById);

// POST /api/clubs - Create new club (club manager only)
router.post('/', authMiddleware, roleMiddleware(['clubManager', 'admin']), createClub);

// PATCH /api/clubs/:id - Update club (owner or admin)
router.patch('/:id', authMiddleware, updateClub);

// PATCH /api/clubs/:id/status - Update club status (admin only)
router.patch('/:id/status', authMiddleware, roleMiddleware(['admin']), updateClubStatus);

// DELETE /api/clubs/:id - Delete club (owner or admin)
router.delete('/:id', authMiddleware, deleteClub);

// GET /api/clubs/:id/members - Get club members (owner or admin)
router.get('/:id/members', authMiddleware, getClubMembers);

// GET /api/clubs/:id/events - Get club events
// Public route, but behavior changes based on authentication
router.get('/:id/events', (req, res, next) => {
  // Try to authenticate, but don't fail if no token
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authMiddleware(req, res, next);
  }
  next();
}, getClubEvents);

export default router;
