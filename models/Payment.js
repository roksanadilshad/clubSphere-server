import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema({
  userEmail: {
    type: String,
    required: [true, 'User email is required'],
    lowercase: true,
    trim: true
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'User ID is required']
  },
  amount: {
    type: Number,
    required: [true, 'Payment amount is required'],
    min: [0, 'Payment amount cannot be negative']
  },
  type: {
    type: String,
    enum: {
      values: ['membership', 'event'],
      message: '{VALUE} is not a valid payment type'
    },
    required: [true, 'Payment type is required']
  },
  clubId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Club'
  },
  eventId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Event'
  },
  stripePaymentIntentId: {
    type: String,
    required: [true, 'Stripe payment intent ID is required'],
    unique: true,
    trim: true
  },
  status: {
    type: String,
    enum: {
      values: ['pending', 'succeeded', 'failed'],
      message: '{VALUE} is not a valid payment status'
    },
    default: 'pending'
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Indexes for queries (stripePaymentIntentId already has unique index)
paymentSchema.index({ userId: 1 });
paymentSchema.index({ type: 1 });
paymentSchema.index({ createdAt: 1 });

const Payment = mongoose.model('Payment', paymentSchema);

export default Payment;
