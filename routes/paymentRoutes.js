import express from 'express';
import {
  createPaymentIntent,
  handleWebhook,
  getPayments,
  getPaymentStats
} from '../controllers/paymentController.js';
import firebaseAuthMiddleware from '../middleware/firebaseAuth.js';
import roleMiddleware from '../middleware/roleMiddleware.js';

const router = express.Router();

// Create payment intent (authenticated users)
router.post('/create-intent', firebaseAuthMiddleware, createPaymentIntent);

// Stripe webhook (no auth - verified by Stripe signature)
// Note: Raw body middleware is applied in index.js before this route
router.post('/webhook', handleWebhook);

// Get payments (authenticated users - admin sees all, others see own)
router.get('/', firebaseAuthMiddleware, getPayments);

// Get payment statistics (admin only)
router.get('/stats', firebaseAuthMiddleware, roleMiddleware(['admin']), getPaymentStats);

export default router;
