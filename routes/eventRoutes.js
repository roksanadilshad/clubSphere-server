import express from 'express';
import {
  getAllEvents,
  getEventById,
  createEvent,
  updateEvent,
  deleteEvent,
  getEventRegistrations
} from '../controllers/eventController.js';
import authMiddleware from '../middleware/authMiddleware.js';
import roleMiddleware from '../middleware/roleMiddleware.js';

const router = express.Router();

// GET /api/events - Get all events with search, filter, and sort
// Public route
router.get('/', getAllEvents);

// GET /api/events/:id - Get event by ID
// Public route, but behavior changes based on authentication
router.get('/:id', (req, res, next) => {
  // Try to authenticate, but don't fail if no token
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authMiddleware(req, res, next);
  }
  next();
}, getEventById);

// POST /api/events - Create new event (club manager only)
router.post('/', authMiddleware, roleMiddleware(['clubManager', 'admin']), createEvent);

// PATCH /api/events/:id - Update event (owner only)
router.patch('/:id', authMiddleware, updateEvent);

// DELETE /api/events/:id - Delete event (owner only)
router.delete('/:id', authMiddleware, deleteEvent);

// GET /api/events/:id/registrations - Get event registrations (owner or admin)
router.get('/:id/registrations', authMiddleware, getEventRegistrations);

export default router;
