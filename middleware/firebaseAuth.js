import { admin } from '../config/firebase.js';

/**
 * Middleware to verify Firebase authentication token
 * Attaches decoded user information to req.user
 */
const firebaseAuthMiddleware = async (req, res, next) => {
  try {
    // Get token from Authorization header
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ 
        error: 'Unauthorized - No token provided' 
      });
    }

    const token = authHeader.split('Bearer ')[1];

    if (!token) {
      return res.status(401).json({ 
        error: 'Unauthorized - Invalid token format' 
      });
    }

    // Check if Firebase Admin is initialized
    if (!admin || !admin.auth) {
      return res.status(500).json({ 
        error: 'Firebase Admin SDK not initialized' 
      });
    }

    // Verify the Firebase token
    const decodedToken = await admin.auth().verifyIdToken(token);
    
    // Attach user info to request object
    req.user = {
      uid: decodedToken.uid,
      email: decodedToken.email,
      emailVerified: decodedToken.email_verified,
      name: decodedToken.name,
      picture: decodedToken.picture,
    };

    next();
  } catch (error) {
    console.error('Firebase token verification error:', error.message);
    
    if (error.code === 'auth/id-token-expired') {
      return res.status(401).json({ 
        error: 'Unauthorized - Token expired' 
      });
    }
    
    if (error.code === 'auth/argument-error') {
      return res.status(401).json({ 
        error: 'Unauthorized - Invalid token' 
      });
    }

    return res.status(401).json({ 
      error: 'Unauthorized - Token verification failed' 
    });
  }
};

export default firebaseAuthMiddleware;
