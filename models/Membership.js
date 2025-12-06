import mongoose from 'mongoose';

const membershipSchema = new mongoose.Schema({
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
  clubId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Club',
    required: [true, 'Club ID is required']
  },
  status: {
    type: String,
    enum: {
      values: ['active', 'expired', 'pendingPayment'],
      message: '{VALUE} is not a valid membership status'
    },
    default: 'active'
  },
  paymentId: {
    type: String,
    trim: true
  },
  joinedAt: {
    type: Date,
    default: Date.now
  },
  expiresAt: {
    type: Date
  }
});

// Indexes for queries
membershipSchema.index({ userId: 1 });
membershipSchema.index({ clubId: 1 });
membershipSchema.index({ status: 1 });

// Compound index for uniqueness check and preventing duplicates
membershipSchema.index({ userId: 1, clubId: 1 }, { unique: true });

// Pre-save middleware to prevent duplicate active memberships
membershipSchema.pre('save', async function(next) {
  if (this.isNew) {
    const existingMembership = await mongoose.model('Membership').findOne({
      userId: this.userId,
      clubId: this.clubId,
      status: 'active'
    });
    
    if (existingMembership) {
      const error = new Error('User is already an active member of this club');
      error.code = 'DUPLICATE_MEMBERSHIP';
      return next(error);
    }
  }
  next();
});

const Membership = mongoose.model('Membership', membershipSchema);

export default Membership;
