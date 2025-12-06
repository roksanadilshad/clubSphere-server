import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fc from 'fast-check';
import request from 'supertest';
import express from 'express';
import mongoose from 'mongoose';

// Mock User model
vi.mock('../models/User.js', () => {
  return {
    default: {
      find: vi.fn(),
      findById: vi.fn(),
      create: vi.fn(),
    },
  };
});

// Import after mocking
import { getAllUsers, updateUserRole } from '../controllers/userController.js';
import { generateToken } from '../utils/jwt.js';
import authMiddleware from '../middleware/authMiddleware.js';
import roleMiddleware from '../middleware/roleMiddleware.js';
import User from '../models/User.js';

describe('User Management Property-Based Tests', () => {
  let app;

  beforeEach(() => {
    // Set up JWT secret for tests
    process.env.JWT_SECRET = 'test_secret_key_for_property_testing';

    // Create Express app
    app = express();
    app.use(express.json());
    
    // Add user routes
    app.get('/api/users', authMiddleware, roleMiddleware(['admin']), getAllUsers);
    app.patch('/api/users/:id/role', authMiddleware, roleMiddleware(['admin']), updateUserRole);

    // Clear all mocks
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // Feature: clubsphere-membership-management, Property 56: Admin users display shows all users
  it('Property 56: Admin users display shows all users', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          adminUserId: fc.string({ minLength: 24, maxLength: 24 }).map(s => 
            s.split('').map(c => '0123456789abcdef'[c.charCodeAt(0) % 16]).join('')
          ),
          adminEmail: fc.emailAddress(),
          adminFirebaseUid: fc.uuid(),
        }),
        fc.array(
          fc.record({
            _id: fc.string({ minLength: 24, maxLength: 24 }).map(s => 
              s.split('').map(c => '0123456789abcdef'[c.charCodeAt(0) % 16]).join('')
            ),
            name: fc.string({ minLength: 1, maxLength: 100 }).filter(s => s.trim().length > 0),
            email: fc.emailAddress(),
            photoURL: fc.option(fc.webUrl(), { nil: '' }),
            role: fc.constantFrom('member', 'clubManager', 'admin'),
            firebaseUid: fc.uuid(),
            createdAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        async (adminData, allUsers) => {
          // Generate admin token
          const adminToken = generateToken({
            userId: adminData.adminUserId,
            email: adminData.adminEmail,
            role: 'admin',
            firebaseUid: adminData.adminFirebaseUid,
          });

          // Mock User.find to return all users
          const mockUsers = allUsers.map(user => ({
            ...user,
            _id: new mongoose.Types.ObjectId(user._id),
            select: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
          }));

          User.find.mockReturnValue({
            select: vi.fn().mockReturnThis(),
            sort: vi.fn().mockResolvedValue(allUsers),
          });

          // Make request to get all users
          const response = await request(app)
            .get('/api/users')
            .set('Authorization', `Bearer ${adminToken}`);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.users).toBeDefined();
          expect(Array.isArray(response.body.users)).toBe(true);

          // Verify that all users are returned
          expect(response.body.users.length).toBe(allUsers.length);

          // Verify that each user has the required fields
          response.body.users.forEach((user, index) => {
            expect(user).toHaveProperty('id');
            expect(user).toHaveProperty('name');
            expect(user).toHaveProperty('email');
            expect(user).toHaveProperty('role');
            expect(user).toHaveProperty('createdAt');
            
            // Verify the data matches
            expect(user.name).toBe(allUsers[index].name);
            expect(user.email).toBe(allUsers[index].email);
            expect(user.role).toBe(allUsers[index].role);
          });

          // Verify User.find was called
          expect(User.find).toHaveBeenCalled();
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 57: Admin role change updates user role
  it('Property 57: Admin role change updates user role', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          adminUserId: fc.string({ minLength: 24, maxLength: 24 }).map(s => 
            s.split('').map(c => '0123456789abcdef'[c.charCodeAt(0) % 16]).join('')
          ),
          adminEmail: fc.emailAddress(),
          adminFirebaseUid: fc.uuid(),
        }),
        fc.record({
          targetUserId: fc.string({ minLength: 24, maxLength: 24 }).map(s => 
            s.split('').map(c => '0123456789abcdef'[c.charCodeAt(0) % 16]).join('')
          ),
          targetUserName: fc.string({ minLength: 1, maxLength: 100 }).filter(s => s.trim().length > 0),
          targetUserEmail: fc.emailAddress(),
          currentRole: fc.constantFrom('member', 'clubManager', 'admin'),
          newRole: fc.constantFrom('member', 'clubManager', 'admin'),
        }),
        async (adminData, targetUserData) => {
          // Ensure admin and target user are different
          if (adminData.adminUserId === targetUserData.targetUserId) {
            return true; // Skip this case
          }

          // Generate admin token
          const adminToken = generateToken({
            userId: adminData.adminUserId,
            email: adminData.adminEmail,
            role: 'admin',
            firebaseUid: adminData.adminFirebaseUid,
          });

          // Mock target user
          const mockUser = {
            _id: new mongoose.Types.ObjectId(targetUserData.targetUserId),
            name: targetUserData.targetUserName,
            email: targetUserData.targetUserEmail,
            photoURL: '',
            role: targetUserData.currentRole,
            firebaseUid: fc.sample(fc.uuid(), 1)[0],
            createdAt: new Date(),
            updatedAt: new Date(),
            save: vi.fn().mockResolvedValue(true),
          };

          User.findById.mockResolvedValue(mockUser);

          // Make request to update user role
          const response = await request(app)
            .patch(`/api/users/${targetUserData.targetUserId}/role`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ role: targetUserData.newRole });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.user).toBeDefined();
          expect(response.body.user.role).toBe(targetUserData.newRole);

          // Verify that the user's role was updated in the mock
          expect(mockUser.role).toBe(targetUserData.newRole);
          expect(mockUser.save).toHaveBeenCalled();

          // Verify User.findById was called with correct ID
          expect(User.findById).toHaveBeenCalledWith(targetUserData.targetUserId);
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 58: Admin cannot change own role
  it('Property 58: Admin cannot change own role', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          adminUserId: fc.string({ minLength: 24, maxLength: 24 }).map(s => 
            s.split('').map(c => '0123456789abcdef'[c.charCodeAt(0) % 16]).join('')
          ),
          adminEmail: fc.emailAddress(),
          adminFirebaseUid: fc.uuid(),
          adminName: fc.string({ minLength: 1, maxLength: 100 }).filter(s => s.trim().length > 0),
        }),
        fc.constantFrom('member', 'clubManager', 'admin'),
        async (adminData, newRole) => {
          // Generate admin token
          const adminToken = generateToken({
            userId: adminData.adminUserId,
            email: adminData.adminEmail,
            role: 'admin',
            firebaseUid: adminData.adminFirebaseUid,
          });

          // Mock admin user
          const mockAdminUser = {
            _id: new mongoose.Types.ObjectId(adminData.adminUserId),
            name: adminData.adminName,
            email: adminData.adminEmail,
            photoURL: '',
            role: 'admin',
            firebaseUid: adminData.adminFirebaseUid,
            createdAt: new Date(),
            updatedAt: new Date(),
            save: vi.fn().mockResolvedValue(true),
          };

          User.findById.mockResolvedValue(mockAdminUser);

          // Make request to update own role
          const response = await request(app)
            .patch(`/api/users/${adminData.adminUserId}/role`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ role: newRole });

          // Verify response - should be 403 Forbidden
          expect(response.status).toBe(403);
          expect(response.body.error).toBeDefined();
          expect(response.body.error.toLowerCase()).toContain('cannot change your own role');

          // Verify that save was NOT called (role was not updated)
          expect(mockAdminUser.save).not.toHaveBeenCalled();

          // Verify that the admin's role remains unchanged
          expect(mockAdminUser.role).toBe('admin');
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);
});
