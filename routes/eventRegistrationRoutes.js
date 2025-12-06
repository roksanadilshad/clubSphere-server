import express from 'express';
import {
  getAllEventRegistrations,
  createEventRegistration,
  getMyEvents
} from '../controllers/eventRegistrationController.js';
import authMiddleware from '../middleware/authMiddleware.js';

const router = express.Router();

// GET /api/event-registrations/my-events - Get user's registered events (must be before /:id route)
router.get('/my-events', authMiddleware, getMyEvents);

// GET /api/event-registrations - Get all event registrations with filters
router.get('/', authMiddleware, getAllEventRegistrations);

// POST /api/event-registrations - Create new event registration
router.post('/', authMiddleware, createEventRegistration);

export default router;
