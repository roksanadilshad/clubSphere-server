import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Name is required'],
    trim: true
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address']
  },
  photoURL: {
    type: String,
    trim: true
  },
  role: {
    type: String,
    enum: {
      values: ['admin', 'clubManager', 'member'],
      message: '{VALUE} is not a valid role'
    },
    default: 'member'
  },
  firebaseUid: {
    type: String,
    required: [true, 'Firebase UID is required'],
    unique: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date
  }
}, {
  timestamps: true
});

// Index for role-based queries (email and firebaseUid already have unique indexes)
userSchema.index({ role: 1 });

const User = mongoose.model('User', userSchema);

export default User;
