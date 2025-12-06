import mongoose from 'mongoose';

const clubSchema = new mongoose.Schema({
  clubName: {
    type: String,
    required: [true, 'Club name is required'],
    trim: true
  },
  description: {
    type: String,
    required: [true, 'Description is required'],
    trim: true
  },
  category: {
    type: String,
    required: [true, 'Category is required'],
    trim: true
  },
  location: {
    type: String,
    required: [true, 'Location is required'],
    trim: true
  },
  bannerImage: {
    type: String,
    required: [true, 'Banner image is required'],
    trim: true
  },
  membershipFee: {
    type: Number,
    required: [true, 'Membership fee is required'],
    min: [0, 'Membership fee cannot be negative'],
    default: 0
  },
  status: {
    type: String,
    enum: {
      values: ['pending', 'approved', 'rejected'],
      message: '{VALUE} is not a valid status'
    },
    default: 'pending'
  },
  managerEmail: {
    type: String,
    required: [true, 'Manager email is required'],
    lowercase: true,
    trim: true
  },
  managerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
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

// Indexes for filtering and searching
clubSchema.index({ managerEmail: 1 });
clubSchema.index({ status: 1 });
clubSchema.index({ category: 1 });
clubSchema.index({ clubName: 'text' });

// Virtual field for member count
clubSchema.virtual('memberCount', {
  ref: 'Membership',
  localField: '_id',
  foreignField: 'clubId',
  count: true,
  match: { status: 'active' }
});

// Virtual field for event count
clubSchema.virtual('eventCount', {
  ref: 'Event',
  localField: '_id',
  foreignField: 'clubId',
  count: true
});

const Club = mongoose.model('Club', clubSchema);

export default Club;
