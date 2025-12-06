import mongoose from 'mongoose';

const eventSchema = new mongoose.Schema({
  clubId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Club',
    required: [true, 'Club ID is required']
  },
  title: {
    type: String,
    required: [true, 'Event title is required'],
    trim: true
  },
  description: {
    type: String,
    required: [true, 'Event description is required'],
    trim: true
  },
  eventDate: {
    type: Date,
    required: [true, 'Event date is required']
  },
  location: {
    type: String,
    required: [true, 'Event location is required'],
    trim: true
  },
  isPaid: {
    type: Boolean,
    default: false
  },
  eventFee: {
    type: Number,
    min: [0, 'Event fee cannot be negative'],
    default: 0
  },
  maxAttendees: {
    type: Number,
    min: [1, 'Maximum attendees must be at least 1']
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes for queries
eventSchema.index({ clubId: 1 });
eventSchema.index({ eventDate: 1 });
eventSchema.index({ title: 'text' });

// Validation: if isPaid is true, eventFee must be greater than 0
eventSchema.pre('save', function(next) {
  if (this.isPaid && this.eventFee <= 0) {
    const error = new Error('Paid events must have an event fee greater than 0');
    error.code = 'INVALID_EVENT_FEE';
    return next(error);
  }
  next();
});

// Virtual field for registration count
eventSchema.virtual('registrationCount', {
  ref: 'EventRegistration',
  localField: '_id',
  foreignField: 'eventId',
  count: true,
  match: { status: 'registered' }
});

// Virtual field to check if event is full
eventSchema.virtual('isFull').get(function() {
  if (!this.maxAttendees) {
    return false;
  }
  // Note: registrationCount needs to be populated for this to work
  return this.registrationCount >= this.maxAttendees;
});

const Event = mongoose.model('Event', eventSchema);

export default Event;
