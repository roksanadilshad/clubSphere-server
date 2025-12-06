import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fc from 'fast-check';
import request from 'supertest';
import express from 'express';
import firebaseAuthMiddleware from '../middleware/firebaseAuth.js';

// Mock Firebase Admin
vi.mock('../config/firebase.js', () => {
  const mockAuth = {
    verifyIdToken: vi.fn(),
  };
  
  return {
    admin: {
      auth: () => mockAuth,
    },
    default: vi.fn(),
  };
});

describe('Firebase Authentication Middleware - Property-Based Tests', () => {
  let app;
  let mockAuth;

  beforeEach(async () => {
    // Create a fresh Express app for each test
    app = express();
    app.use(express.json());
    
    // Add a protected test route
    app.get('/api/test/protected', firebaseAuthMiddleware, (req, res) => {
      res.json({ 
        message: 'Protected route accessed successfully',
        user: req.user 
      });
    });

    // Import the mocked firebase config to get access to the mock
    const { admin } = await import('../config/firebase.js');
    mockAuth = admin.auth();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // Feature: clubsphere-membership-management, Property 67: Protected endpoints verify Firebase token
  it('Property 67: Protected endpoints verify Firebase token', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          uid: fc.string({ minLength: 1, maxLength: 128 }),
          email: fc.emailAddress(),
          email_verified: fc.boolean(),
          name: fc.string({ minLength: 1, maxLength: 100 }),
          picture: fc.webUrl(),
        }),
        async (userData) => {
          // Mock successful token verification
          mockAuth.verifyIdToken.mockResolvedValue(userData);

          // Generate a valid-looking token
          const token = fc.sample(fc.string({ minLength: 100, maxLength: 200 }), 1)[0];

          // Make request with valid token
          const response = await request(app)
            .get('/api/test/protected')
            .set('Authorization', `Bearer ${token}`);

          // Verify that verifyIdToken was called
          expect(mockAuth.verifyIdToken).toHaveBeenCalledWith(token);
          
          // Verify successful response
          expect(response.status).toBe(200);
          expect(response.body.user).toBeDefined();
          expect(response.body.user.uid).toBe(userData.uid);
          expect(response.body.user.email).toBe(userData.email);
        }
      ),
      { numRuns: 50 } // Reduced from 100 to 50 for HTTP-based tests
    );
  }, 15000); // 15 second timeout for property-based test with HTTP requests

  // Feature: clubsphere-membership-management, Property 68: Invalid token returns 401 error
  it('Property 68: Invalid token returns 401 error', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 10, maxLength: 200 }), // Random invalid token
        fc.constantFrom(
          'auth/id-token-expired',
          'auth/argument-error',
          'auth/invalid-token',
          'auth/token-revoked'
        ),
        async (invalidToken, errorCode) => {
          // Mock token verification failure
          const error = new Error('Token verification failed');
          error.code = errorCode;
          mockAuth.verifyIdToken.mockRejectedValue(error);

          // Test with invalid token
          const response = await request(app)
            .get('/api/test/protected')
            .set('Authorization', `Bearer ${invalidToken}`);

          // Verify 401 status code
          expect(response.status).toBe(401);
          expect(response.body.error).toBeDefined();
          expect(response.body.error).toMatch(/Unauthorized/i);
        }
      ),
      { numRuns: 100 }
    );
  });

  // Additional test: Missing Authorization header
  it('Property 68 (edge case): Missing Authorization header returns 401', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constant(null),
        async () => {
          // Make request without Authorization header
          const response = await request(app)
            .get('/api/test/protected');

          // Verify 401 status code
          expect(response.status).toBe(401);
          expect(response.body.error).toBeDefined();
          expect(response.body.error).toMatch(/Unauthorized/i);
        }
      ),
      { numRuns: 100 }
    );
  });

  // Additional test: Malformed Authorization header
  it('Property 68 (edge case): Malformed Authorization header returns 401', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string({ minLength: 1, maxLength: 50 }), // Random string without "Bearer "
          fc.constant('Bearer'), // Just "Bearer" without token
          fc.constant('Bearer '), // "Bearer " with empty token
        ),
        async (malformedHeader) => {
          // Make request with malformed Authorization header
          const response = await request(app)
            .get('/api/test/protected')
            .set('Authorization', malformedHeader);

          // Verify 401 status code
          expect(response.status).toBe(401);
          expect(response.body.error).toBeDefined();
          expect(response.body.error).toMatch(/Unauthorized/i);
        }
      ),
      { numRuns: 100 }
    );
  });

  // Additional test: Successful token verification attaches user info (Property 71)
  it('Property 71: Successful token verification attaches user info', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          uid: fc.string({ minLength: 1, maxLength: 128 }),
          email: fc.emailAddress(),
          email_verified: fc.boolean(),
          name: fc.string({ minLength: 1, maxLength: 100 }),
          picture: fc.webUrl(),
        }),
        async (userData) => {
          // Mock successful token verification
          mockAuth.verifyIdToken.mockResolvedValue(userData);

          // Generate a valid-looking token
          const token = fc.sample(fc.string({ minLength: 100, maxLength: 200 }), 1)[0];

          // Make request with valid token
          const response = await request(app)
            .get('/api/test/protected')
            .set('Authorization', `Bearer ${token}`);

          // Verify that user info is attached to the response
          expect(response.status).toBe(200);
          expect(response.body.user).toBeDefined();
          expect(response.body.user.uid).toBe(userData.uid);
          expect(response.body.user.email).toBe(userData.email);
          expect(response.body.user.emailVerified).toBe(userData.email_verified);
          expect(response.body.user.name).toBe(userData.name);
          expect(response.body.user.picture).toBe(userData.picture);
        }
      ),
      { numRuns: 50 } // Reduced from 100 to 50 for HTTP-based tests
    );
  }, 15000); // 15 second timeout for property-based test with HTTP requests
});
