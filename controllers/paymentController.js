import stripe from '../config/stripe.js';
import Payment from '../models/Payment.js';
import Membership from '../models/Membership.js';
import EventRegistration from '../models/EventRegistration.js';
import Club from '../models/Club.js';
import Event from '../models/Event.js';

/**
 * Create a Stripe payment intent
 * POST /api/payments/create-intent
 */
export const createPaymentIntent = async (req, res) => {
  try {
    const { amount, type, clubId, eventId } = req.body;
    const userId = req.user.userId;
    const userEmail = req.user.email;

    // Validate required fields
    if (!amount || !type) {
      return res.status(400).json({ 
        message: 'Amount and type are required' 
      });
    }

    // Validate type
    if (!['membership', 'event'].includes(type)) {
      return res.status(400).json({ 
        message: 'Invalid payment type. Must be "membership" or "event"' 
      });
    }

    // Validate amount
    if (amount <= 0) {
      return res.status(400).json({ 
        message: 'Amount must be greater than zero' 
      });
    }

    // Validate clubId for membership payments
    if (type === 'membership' && !clubId) {
      return res.status(400).json({ 
        message: 'Club ID is required for membership payments' 
      });
    }

    // Validate eventId for event payments
    if (type === 'event' && !eventId) {
      return res.status(400).json({ 
        message: 'Event ID is required for event payments' 
      });
    }

    // Create payment intent with Stripe
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(amount * 100), // Convert to cents
      currency: 'usd',
      metadata: {
        userId: userId.toString(),
        userEmail,
        type,
        ...(clubId && { clubId: clubId.toString() }),
        ...(eventId && { eventId: eventId.toString() })
      }
    });

    // Return client secret to frontend
    res.status(200).json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id
    });
  } catch (error) {
    console.error('Error creating payment intent:', error);
    res.status(500).json({ 
      message: 'Failed to create payment intent',
      error: error.message 
    });
  }
};

/**
 * Handle Stripe webhook events
 * POST /api/payments/webhook
 */
export const handleWebhook = async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  let event;

  try {
    // Verify webhook signature
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).json({ message: `Webhook Error: ${err.message}` });
  }

  // Handle the event
  try {
    switch (event.type) {
      case 'payment_intent.succeeded':
        await handlePaymentSuccess(event.data.object);
        break;
      case 'payment_intent.payment_failed':
        await handlePaymentFailure(event.data.object);
        break;
      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    res.status(200).json({ received: true });
  } catch (error) {
    console.error('Error handling webhook:', error);
    res.status(500).json({ 
      message: 'Webhook handler failed',
      error: error.message 
    });
  }
};

/**
 * Handle successful payment
 */
const handlePaymentSuccess = async (paymentIntent) => {
  const { id, amount, metadata } = paymentIntent;
  const { userId, userEmail, type, clubId, eventId } = metadata;

  // Create payment record
  const payment = await Payment.create({
    userEmail,
    userId,
    amount: amount / 100, // Convert from cents to dollars
    type,
    clubId: clubId || undefined,
    eventId: eventId || undefined,
    stripePaymentIntentId: id,
    status: 'succeeded'
  });

  // Update membership or event registration status
  if (type === 'membership' && clubId) {
    await Membership.findOneAndUpdate(
      { userId, clubId, status: 'pendingPayment' },
      { status: 'active', paymentId: id },
      { new: true }
    );
  } else if (type === 'event' && eventId) {
    await EventRegistration.findOneAndUpdate(
      { userId, eventId, status: 'pendingPayment' },
      { status: 'registered', paymentId: id },
      { new: true }
    );
  }

  console.log('Payment succeeded:', payment._id);
};

/**
 * Handle failed payment
 */
const handlePaymentFailure = async (paymentIntent) => {
  const { id, metadata } = paymentIntent;
  const { userId, userEmail, type, clubId, eventId } = metadata;

  // Create payment record with failed status
  await Payment.create({
    userEmail,
    userId,
    amount: paymentIntent.amount / 100,
    type,
    clubId: clubId || undefined,
    eventId: eventId || undefined,
    stripePaymentIntentId: id,
    status: 'failed'
  });

  console.log('Payment failed:', id);
};

/**
 * Get payments with filters
 * GET /api/payments
 */
export const getPayments = async (req, res) => {
  try {
    const { type, userId: queryUserId } = req.query;
    const userRole = req.user.role;
    const currentUserId = req.user.userId;

    // Build query
    let query = {};

    // Admin can see all payments, others only see their own
    if (userRole !== 'admin') {
      query.userId = currentUserId;
    } else if (queryUserId) {
      query.userId = queryUserId;
    }

    // Filter by type if provided
    if (type && ['membership', 'event'].includes(type)) {
      query.type = type;
    }

    // Fetch payments with populated references
    const payments = await Payment.find(query)
      .populate('userId', 'name email')
      .populate('clubId', 'clubName')
      .populate('eventId', 'title')
      .sort({ createdAt: -1 });

    res.status(200).json(payments);
  } catch (error) {
    console.error('Error fetching payments:', error);
    res.status(500).json({ 
      message: 'Failed to fetch payments',
      error: error.message 
    });
  }
};

/**
 * Get payment statistics (admin only)
 * GET /api/payments/stats
 */
export const getPaymentStats = async (req, res) => {
  try {
    // Calculate total revenue (only succeeded payments)
    const totalRevenue = await Payment.aggregate([
      { $match: { status: 'succeeded' } },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);

    // Count payments by type
    const paymentsByType = await Payment.aggregate([
      { $match: { status: 'succeeded' } },
      { $group: { _id: '$type', count: { $sum: 1 }, total: { $sum: '$amount' } } }
    ]);

    // Payments over time (last 12 months)
    const twelveMonthsAgo = new Date();
    twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12);

    const paymentsOverTime = await Payment.aggregate([
      { 
        $match: { 
          status: 'succeeded',
          createdAt: { $gte: twelveMonthsAgo }
        } 
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          count: { $sum: 1 },
          total: { $sum: '$amount' }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    res.status(200).json({
      totalRevenue: totalRevenue[0]?.total || 0,
      paymentsByType: paymentsByType.reduce((acc, item) => {
        acc[item._id] = { count: item.count, total: item.total };
        return acc;
      }, {}),
      paymentsOverTime
    });
  } catch (error) {
    console.error('Error fetching payment stats:', error);
    res.status(500).json({ 
      message: 'Failed to fetch payment statistics',
      error: error.message 
    });
  }
};
