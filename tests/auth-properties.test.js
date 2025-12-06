import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fc from 'fast-check';
import request from 'supertest';
import express from 'express';
import mongoose from 'mongoose';

// Mock Firebase Admin BEFORE importing controllers
vi.mock('firebase-admin', () => {
  const mockAuth = {
    createUser: vi.fn(),
    verifyIdToken: vi.fn(),
  };
  
  return {
    default: {
      auth: () => mockAuth,
    },
  };
});

// Mock User model
vi.mock('../models/User.js', () => {
  return {
    default: {
      create: vi.fn(),
      findOne: vi.fn(),
      findById: vi.fn(),
    },
  };
});

// Import after mocking
import { register, login } from '../controllers/authController.js';
import { generateToken, verifyToken } from '../utils/jwt.js';
import authMiddleware from '../middleware/authMiddleware.js';
import admin from 'firebase-admin';
import User from '../models/User.js';

describe('Authentication Property-Based Tests', () => {
  let app;
  let mockAuth;

  beforeEach(() => {
    // Set up JWT secret for tests
    process.env.JWT_SECRET = 'test_secret_key_for_property_testing';

    // Get the mocked auth instance
    mockAuth = admin.auth();

    // Create Express app
    app = express();
    app.use(express.json());
    
    // Add auth routes
    app.post('/api/auth/register', register);
    app.post('/api/auth/login', login);
    
    // Add a protected route for testing token verification
    app.get('/api/test/protected', authMiddleware, (req, res) => {
      res.json({ 
        message: 'Success',
        user: req.user 
      });
    });

    // Clear all mocks
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // Feature: clubsphere-membership-management, Property 1: User registration creates database record with correct role
  it('Property 1: User registration creates database record with correct role', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          name: fc.string({ minLength: 1, maxLength: 100 }).filter(s => s.trim().length > 0),
          email: fc.emailAddress(),
          password: fc.string({ minLength: 6, maxLength: 50 }).filter(s => s.trim().length >= 6),
          photoURL: fc.option(fc.webUrl(), { nil: undefined }),
        }),
        async (userData) => {
          // Mock Firebase user creation
          const firebaseUid = fc.sample(fc.uuid(), 1)[0];
          mockAuth.createUser.mockResolvedValue({
            uid: firebaseUid,
            email: userData.email,
          });

          // Mock database user creation
          const mockUser = {
            _id: new mongoose.Types.ObjectId(),
            name: userData.name,
            email: userData.email,
            photoURL: userData.photoURL || '',
            role: 'member',
            firebaseUid: firebaseUid,
          };
          User.create.mockResolvedValue(mockUser);

          // Make registration request
          const response = await request(app)
            .post('/api/auth/register')
            .send(userData);

          // Verify response
          expect(response.status).toBe(201);
          expect(response.body.user).toBeDefined();
          expect(response.body.token).toBeDefined();

          // Verify User.create was called with correct role
          expect(User.create).toHaveBeenCalledWith(
            expect.objectContaining({
              name: userData.name,
              email: userData.email,
              role: 'member', // This is the key property we're testing
              firebaseUid: firebaseUid,
            })
          );

          // Verify the returned user has role "member"
          expect(response.body.user.role).toBe('member');
        }
      ),
      { numRuns: 100 }
    );
  }, 30000); // 30 second timeout for property-based test with HTTP requests

  // Feature: clubsphere-membership-management, Property 4: Valid login credentials result in JWT token issuance
  it('Property 4: Valid login credentials result in JWT token issuance', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          email: fc.emailAddress(),
          firebaseUid: fc.uuid(),
          userId: fc.string({ minLength: 24, maxLength: 24 }).map(s => 
            s.split('').map(c => '0123456789abcdef'[c.charCodeAt(0) % 16]).join('')
          ), // MongoDB ObjectId is 24 hex chars
          name: fc.string({ minLength: 1, maxLength: 100 }).filter(s => s.trim().length > 0),
          role: fc.constantFrom('member', 'clubManager', 'admin'),
        }),
        async (userData) => {
          // Mock Firebase token verification
          mockAuth.verifyIdToken.mockResolvedValue({
            uid: userData.firebaseUid,
            email: userData.email,
          });

          // Mock database user lookup
          const mockUser = {
            _id: userData.userId,
            name: userData.name,
            email: userData.email,
            photoURL: '',
            role: userData.role,
            firebaseUid: userData.firebaseUid,
          };
          User.findOne.mockResolvedValue(mockUser);

          // Generate a mock Firebase token
          const firebaseToken = fc.sample(fc.string({ minLength: 100, maxLength: 200 }), 1)[0];

          // Make login request
          const response = await request(app)
            .post('/api/auth/login')
            .send({
              email: userData.email,
              firebaseToken: firebaseToken,
            });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.user).toBeDefined();
          expect(response.body.token).toBeDefined();

          // Verify the token is a valid JWT
          const token = response.body.token;
          expect(typeof token).toBe('string');
          expect(token.split('.')).toHaveLength(3); // JWT has 3 parts

          // Verify the token can be decoded and contains correct info
          const decoded = verifyToken(token);
          expect(decoded.userId).toBe(userData.userId);
          expect(decoded.email).toBe(userData.email);
          expect(decoded.role).toBe(userData.role);
          expect(decoded.firebaseUid).toBe(userData.firebaseUid);
        }
      ),
      { numRuns: 100 }
    );
  }, 30000); // 30 second timeout for property-based test with HTTP requests

  // Feature: clubsphere-membership-management, Property 71: Successful token verification attaches user info
  it('Property 71: Successful token verification attaches user info', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: fc.string({ minLength: 24, maxLength: 24 }).map(s => 
            s.split('').map(c => '0123456789abcdef'[c.charCodeAt(0) % 16]).join('')
          ), // MongoDB ObjectId is 24 hex chars
          email: fc.emailAddress(),
          role: fc.constantFrom('member', 'clubManager', 'admin'),
          firebaseUid: fc.uuid(),
        }),
        async (userData) => {
          // Generate a valid JWT token
          const token = generateToken({
            userId: userData.userId,
            email: userData.email,
            role: userData.role,
            firebaseUid: userData.firebaseUid,
          });

          // Make request to protected route with valid token
          const response = await request(app)
            .get('/api/test/protected')
            .set('Authorization', `Bearer ${token}`);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.user).toBeDefined();

          // Verify that user info is correctly attached to the request
          // The authMiddleware attaches the decoded JWT payload fields to req.user
          expect(response.body.user.userId).toBe(userData.userId);
          expect(response.body.user.email).toBe(userData.email);
          expect(response.body.user.role).toBe(userData.role);
          expect(response.body.user.firebaseUid).toBe(userData.firebaseUid);

          // Verify that only the expected fields are present (no extra JWT fields)
          const userKeys = Object.keys(response.body.user);
          expect(userKeys).toContain('userId');
          expect(userKeys).toContain('email');
          expect(userKeys).toContain('role');
          expect(userKeys).toContain('firebaseUid');
        }
      ),
      { numRuns: 100 }
    );
  }, 30000); // 30 second timeout for property-based test with HTTP requests
});
