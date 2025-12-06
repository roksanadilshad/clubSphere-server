import mongoose from 'mongoose';

const eventRegistrationSchema = new mongoose.Schema({
  eventId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Event',
    required: [true, 'Event ID is required']
  },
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
      values: ['registered', 'cancelled'],
      message: '{VALUE} is not a valid registration status'
    },
    default: 'registered'
  },
  paymentId: {
    type: String,
    trim: true
  },
  registeredAt: {
    type: Date,
    default: Date.now
  }
});

// Indexes for queries
eventRegistrationSchema.index({ eventId: 1 });
eventRegistrationSchema.index({ userId: 1 });

// Compound index for uniqueness check and preventing duplicates
eventRegistrationSchema.index({ userId: 1, eventId: 1 }, { unique: true });

// Pre-save middleware to prevent duplicate registrations
eventRegistrationSchema.pre('save', async function(next) {
  if (this.isNew) {
    const existingRegistration = await mongoose.model('EventRegistration').findOne({
      userId: this.userId,
      eventId: this.eventId,
      status: 'registered'
    });
    
    if (existingRegistration) {
      const error = new Error('User is already registered for this event');
      error.code = 'DUPLICATE_REGISTRATION';
      return next(error);
    }
  }
  next();
});

const EventRegistration = mongoose.model('EventRegistration', eventRegistrationSchema);

export default EventRegistration;
