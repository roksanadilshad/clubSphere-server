import express from 'express';
import { register, login, googleLogin, verify } from '../controllers/authController.js';
import authMiddleware from '../middleware/authMiddleware.js';

const router = express.Router();

// POST /api/auth/register - Register new user
router.post('/register', register);

// POST /api/auth/login - Login with email/password
router.post('/login', login);

// POST /api/auth/google-login - Login with Google
router.post('/google-login', googleLogin);

// GET /api/auth/verify - Verify JWT token
router.get('/verify', authMiddleware, verify);

export default router;
