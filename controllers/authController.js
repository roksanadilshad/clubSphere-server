import User from '../models/User.js';
import admin from 'firebase-admin';
import { generateToken } from '../utils/jwt.js';

/**
 * Register a new user with email/password
 * POST /api/auth/register
 */
export const register = async (req, res) => {
  try {
    const { name, email, password, photoURL } = req.body;

    // Validate required fields
    if (!name || !email || !password) {
      return res.status(400).json({ 
        error: 'Name, email, and password are required' 
      });
    }

    // Create Firebase user
    let firebaseUser;
    try {
      firebaseUser = await admin.auth().createUser({
        email,
        password,
        displayName: name,
        photoURL: photoURL || undefined
      });
    } catch (firebaseError) {
      console.error('Firebase user creation error:', firebaseError);
      return res.status(400).json({ 
        error: firebaseError.message || 'Failed to create Firebase user' 
      });
    }

    // Create user in database with role "member"
    const user = await User.create({
      name,
      email,
      photoURL: photoURL || '',
      role: 'member',
      firebaseUid: firebaseUser.uid
    });

    // Generate JWT token
    const token = generateToken({
      userId: user._id, 
      email: user.email, 
      role: user.role,
      firebaseUid: user.firebaseUid
    });

    res.status(201).json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        photoURL: user.photoURL,
        role: user.role
      },
      token
    });
  } catch (error) {
    console.error('Registration error:', error);
    
    // Handle duplicate email error
    if (error.code === 11000) {
      return res.status(400).json({ 
        error: 'Email already exists' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Registration failed' 
    });
  }
};

/**
 * Login with email/password
 * POST /api/auth/login
 */
export const login = async (req, res) => {
  try {
    const { email, firebaseToken } = req.body;

    if (!email || !firebaseToken) {
      return res.status(400).json({ 
        error: 'Email and Firebase token are required' 
      });
    }

    // Verify Firebase token
    let decodedToken;
    try {
      decodedToken = await admin.auth().verifyIdToken(firebaseToken);
    } catch (firebaseError) {
      console.error('Firebase token verification error:', firebaseError);
      return res.status(401).json({ 
        error: 'Invalid Firebase token' 
      });
    }

    // Find user in database
    const user = await User.findOne({ email: email.toLowerCase() });
    
    if (!user) {
      return res.status(404).json({ 
        error: 'User not found' 
      });
    }

    // Verify Firebase UID matches
    if (user.firebaseUid !== decodedToken.uid) {
      return res.status(401).json({ 
        error: 'Authentication failed' 
      });
    }

    // Generate JWT token
    const token = generateToken({
      userId: user._id, 
      email: user.email, 
      role: user.role,
      firebaseUid: user.firebaseUid
    });

    res.json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        photoURL: user.photoURL,
        role: user.role
      },
      token
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ 
      error: error.message || 'Login failed' 
    });
  }
};

/**
 * Login with Google (Firebase authentication)
 * POST /api/auth/google-login
 */
export const googleLogin = async (req, res) => {
  try {
    const { firebaseToken } = req.body;

    if (!firebaseToken) {
      return res.status(400).json({ 
        error: 'Firebase token is required' 
      });
    }

    // Verify Firebase token
    let decodedToken;
    try {
      decodedToken = await admin.auth().verifyIdToken(firebaseToken);
    } catch (firebaseError) {
      console.error('Firebase token verification error:', firebaseError);
      return res.status(401).json({ 
        error: 'Invalid Firebase token' 
      });
    }

    const { uid, email, name, picture } = decodedToken;

    // Find or create user
    let user = await User.findOne({ firebaseUid: uid });

    if (!user) {
      // Create new user with role "member"
      user = await User.create({
        name: name || email.split('@')[0],
        email,
        photoURL: picture || '',
        role: 'member',
        firebaseUid: uid
      });
    } else {
      // Update user info if needed
      let updated = false;
      if (name && user.name !== name) {
        user.name = name;
        updated = true;
      }
      if (picture && user.photoURL !== picture) {
        user.photoURL = picture;
        updated = true;
      }
      if (updated) {
        await user.save();
      }
    }

    // Generate JWT token
    const token = generateToken({
      userId: user._id, 
      email: user.email, 
      role: user.role,
      firebaseUid: user.firebaseUid
    });

    res.json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        photoURL: user.photoURL,
        role: user.role
      },
      token
    });
  } catch (error) {
    console.error('Google login error:', error);
    res.status(500).json({ 
      error: error.message || 'Google login failed' 
    });
  }
};

/**
 * Verify JWT token
 * GET /api/auth/verify
 */
export const verify = async (req, res) => {
  try {
    // User info is already attached by authMiddleware
    const user = await User.findById(req.user.userId).select('-__v');
    
    if (!user) {
      return res.status(404).json({ 
        error: 'User not found' 
      });
    }

    res.json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        photoURL: user.photoURL,
        role: user.role
      }
    });
  } catch (error) {
    console.error('Verify error:', error);
    res.status(500).json({ 
      error: error.message || 'Verification failed' 
    });
  }
};
