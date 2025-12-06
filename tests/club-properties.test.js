import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fc from 'fast-check';
import request from 'supertest';
import express from 'express';
import mongoose from 'mongoose';

// Mock Club model
vi.mock('../models/Club.js', () => {
  return {
    default: {
      find: vi.fn(),
      findById: vi.fn(),
      create: vi.fn(),
      findByIdAndDelete: vi.fn(),
    },
  };
});

// Mock User model
vi.mock('../models/User.js', () => {
  return {
    default: {
      findById: vi.fn(),
    },
  };
});

// Mock Membership model
vi.mock('../models/Membership.js', () => {
  return {
    default: {
      find: vi.fn(),
    },
  };
});

// Mock Event model
vi.mock('../models/Event.js', () => {
  return {
    default: {
      find: vi.fn(),
    },
  };
});

// Import after mocking
import {
  getAllClubs,
  getClubById,
  createClub,
  updateClub,
  updateClubStatus,
  deleteClub,
  getClubMembers,
  getClubEvents
} from '../controllers/clubController.js';
import { generateToken } from '../utils/jwt.js';
import authMiddleware from '../middleware/authMiddleware.js';
import roleMiddleware from '../middleware/roleMiddleware.js';
import Club from '../models/Club.js';
import User from '../models/User.js';
import Membership from '../models/Membership.js';
import Event from '../models/Event.js';

describe('Club Operations Property-Based Tests', () => {
  let app;

  beforeEach(() => {
    // Set up JWT secret for tests
    process.env.JWT_SECRET = 'test_secret_key_for_property_testing';

    // Create Express app
    app = express();
    app.use(express.json());
    
    // Add club routes
    app.get('/api/clubs', (req, res, next) => {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        return authMiddleware(req, res, next);
      }
      next();
    }, getAllClubs);
    
    app.get('/api/clubs/:id', (req, res, next) => {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        return authMiddleware(req, res, next);
      }
      next();
    }, getClubById);
    
    app.post('/api/clubs', authMiddleware, roleMiddleware(['clubManager', 'admin']), createClub);
    app.patch('/api/clubs/:id', authMiddleware, updateClub);
    app.patch('/api/clubs/:id/status', authMiddleware, roleMiddleware(['admin']), updateClubStatus);
    app.delete('/api/clubs/:id', authMiddleware, deleteClub);
    app.get('/api/clubs/:id/members', authMiddleware, getClubMembers);
    app.get('/api/clubs/:id/events', (req, res, next) => {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        return authMiddleware(req, res, next);
      }
      next();
    }, getClubEvents);

    // Clear all mocks
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // Helper to generate MongoDB ObjectId strings
  const objectIdString = () => {
    return fc.string({ minLength: 24, maxLength: 24 }).map(s => 
      s.split('').map(c => '0123456789abcdef'[c.charCodeAt(0) % 16]).join('')
    );
  };

  // Helper to generate non-empty strings
  const nonEmptyString = (minLength = 1, maxLength = 100) => {
    return fc.string({ minLength, maxLength })
      .filter(s => s.trim().length > 0);
  };

  // Feature: clubsphere-membership-management, Property 6: Clubs listing displays only approved clubs
  it('Property 6: Clubs listing displays only approved clubs', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            _id: objectIdString(),
            clubName: nonEmptyString(1, 100),
            description: nonEmptyString(1, 500),
            category: nonEmptyString(1, 50),
            location: nonEmptyString(1, 100),
            bannerImage: fc.webUrl(),
            membershipFee: fc.nat(10000),
            status: fc.constantFrom('pending', 'approved', 'rejected'),
            managerEmail: fc.emailAddress(),
            managerId: objectIdString(),
            createdAt: fc.date(),
            updatedAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        async (allClubs) => {
          // Filter to only approved clubs (simulating what the controller does)
          const approvedClubs = allClubs.filter(club => club.status === 'approved');
          
          // Mock Club.find to return only approved clubs
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(approvedClubs.map(club => ({
              ...club,
              _id: new mongoose.Types.ObjectId(club._id),
              memberCount: 0,
              eventCount: 0,
            }))),
          };
          Club.find.mockReturnValue(mockQuery);

          // Make request without authentication (non-admin user)
          const response = await request(app)
            .get('/api/clubs');

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.clubs).toBeDefined();
          expect(Array.isArray(response.body.clubs)).toBe(true);

          // Check that Club.find was called with status: 'approved' query
          expect(Club.find).toHaveBeenCalledWith(
            expect.objectContaining({ status: 'approved' })
          );

          // All returned clubs should have status 'approved'
          response.body.clubs.forEach(club => {
            expect(club.status).toBe('approved');
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 7: Club search returns matching results
  it('Property 7: Club search returns matching results', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            _id: objectIdString(),
            clubName: nonEmptyString(1, 100),
            description: nonEmptyString(1, 500),
            category: nonEmptyString(1, 50),
            location: nonEmptyString(1, 100),
            bannerImage: fc.webUrl(),
            membershipFee: fc.nat(10000),
            status: fc.constant('approved'),
            managerEmail: fc.emailAddress(),
            managerId: objectIdString(),
            createdAt: fc.date(),
            updatedAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        nonEmptyString(1, 50),
        async (allClubs, searchTerm) => {
          // Filter clubs that match the search term (case-insensitive)
          const matchingClubs = allClubs.filter(club =>
            club.clubName.toLowerCase().includes(searchTerm.toLowerCase())
          );

          // Mock Club.find to return matching clubs
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(matchingClubs.map(club => ({
              ...club,
              _id: new mongoose.Types.ObjectId(club._id),
              memberCount: 0,
              eventCount: 0,
            }))),
          };
          Club.find.mockReturnValue(mockQuery);

          // Make request with search query
          const response = await request(app)
            .get('/api/clubs')
            .query({ search: searchTerm });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.clubs).toBeDefined();
          expect(Array.isArray(response.body.clubs)).toBe(true);

          // Verify that Club.find was called with text search query
          expect(Club.find).toHaveBeenCalledWith(
            expect.objectContaining({
              $text: { $search: searchTerm },
              status: 'approved'
            })
          );

          // All returned clubs should match the search term
          response.body.clubs.forEach(club => {
            expect(club.clubName.toLowerCase()).toContain(searchTerm.toLowerCase());
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 8: Category filter returns clubs of selected category
  it('Property 8: Category filter returns clubs of selected category', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            _id: objectIdString(),
            clubName: nonEmptyString(1, 100),
            description: nonEmptyString(1, 500),
            category: fc.constantFrom('Photography', 'Sports', 'Tech', 'Book Club', 'Hiking'),
            location: nonEmptyString(1, 100),
            bannerImage: fc.webUrl(),
            membershipFee: fc.nat(10000),
            status: fc.constant('approved'),
            managerEmail: fc.emailAddress(),
            managerId: objectIdString(),
            createdAt: fc.date(),
            updatedAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        fc.constantFrom('Photography', 'Sports', 'Tech', 'Book Club', 'Hiking'),
        async (allClubs, selectedCategory) => {
          // Filter clubs by category
          const matchingClubs = allClubs.filter(club => club.category === selectedCategory);

          // Mock Club.find to return matching clubs
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(matchingClubs.map(club => ({
              ...club,
              _id: new mongoose.Types.ObjectId(club._id),
              memberCount: 0,
              eventCount: 0,
            }))),
          };
          Club.find.mockReturnValue(mockQuery);

          // Make request with category filter
          const response = await request(app)
            .get('/api/clubs')
            .query({ category: selectedCategory });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.clubs).toBeDefined();
          expect(Array.isArray(response.body.clubs)).toBe(true);

          // Verify that Club.find was called with category query
          expect(Club.find).toHaveBeenCalledWith(
            expect.objectContaining({
              category: selectedCategory,
              status: 'approved'
            })
          );

          // All returned clubs should have the selected category
          response.body.clubs.forEach(club => {
            expect(club.category).toBe(selectedCategory);
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 9: Club sorting orders results correctly
  it('Property 9: Club sorting orders results correctly', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            _id: objectIdString(),
            clubName: nonEmptyString(1, 100),
            description: nonEmptyString(1, 500),
            category: nonEmptyString(1, 50),
            location: nonEmptyString(1, 100),
            bannerImage: fc.webUrl(),
            membershipFee: fc.nat(10000),
            status: fc.constant('approved'),
            managerEmail: fc.emailAddress(),
            managerId: objectIdString(),
            createdAt: fc.date({ min: new Date('2020-01-01'), max: new Date('2025-12-31') })
              .filter(d => !isNaN(d.getTime())),
            updatedAt: fc.date().filter(d => !isNaN(d.getTime())),
          }),
          { minLength: 2, maxLength: 20 }
        ),
        fc.constantFrom('newest', 'oldest', 'feeHigh', 'feeLow'),
        async (allClubs, sortOption) => {
          // Sort clubs according to the sort option
          let sortedClubs = [...allClubs];
          switch (sortOption) {
            case 'newest':
              sortedClubs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
              break;
            case 'oldest':
              sortedClubs.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
              break;
            case 'feeHigh':
              sortedClubs.sort((a, b) => b.membershipFee - a.membershipFee);
              break;
            case 'feeLow':
              sortedClubs.sort((a, b) => a.membershipFee - b.membershipFee);
              break;
          }

          // Mock Club.find to return sorted clubs
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(sortedClubs.map(club => ({
              ...club,
              _id: new mongoose.Types.ObjectId(club._id),
              memberCount: 0,
              eventCount: 0,
            }))),
          };
          Club.find.mockReturnValue(mockQuery);

          // Make request with sort option
          const response = await request(app)
            .get('/api/clubs')
            .query({ sort: sortOption });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.clubs).toBeDefined();
          expect(Array.isArray(response.body.clubs)).toBe(true);

          // Verify that the clubs are sorted correctly
          if (response.body.clubs.length >= 2) {
            for (let i = 0; i < response.body.clubs.length - 1; i++) {
              const current = response.body.clubs[i];
              const next = response.body.clubs[i + 1];

              switch (sortOption) {
                case 'newest':
                  expect(new Date(current.createdAt).getTime()).toBeGreaterThanOrEqual(
                    new Date(next.createdAt).getTime()
                  );
                  break;
                case 'oldest':
                  expect(new Date(current.createdAt).getTime()).toBeLessThanOrEqual(
                    new Date(next.createdAt).getTime()
                  );
                  break;
                case 'feeHigh':
                  expect(current.membershipFee).toBeGreaterThanOrEqual(next.membershipFee);
                  break;
                case 'feeLow':
                  expect(current.membershipFee).toBeLessThanOrEqual(next.membershipFee);
                  break;
              }
            }
          }

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 31: Club creation sets correct initial status and manager
  it('Property 31: Club creation sets correct initial status and manager', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          userName: nonEmptyString(1, 100),
          firebaseUid: fc.uuid(),
        }),
        fc.record({
          clubName: nonEmptyString(1, 100),
          description: nonEmptyString(1, 500),
          category: nonEmptyString(1, 50),
          location: nonEmptyString(1, 100),
          bannerImage: fc.webUrl(),
          membershipFee: fc.nat(10000),
        }),
        async (userData, clubData) => {
          // Generate club manager token
          const managerToken = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock User.findById to return the manager
          User.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(userData.userId),
            name: userData.userName,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock Club.create
          const mockClubId = fc.sample(objectIdString(), 1)[0];
          const mockCreatedClub = {
            _id: new mongoose.Types.ObjectId(mockClubId),
            ...clubData,
            status: 'pending',
            managerEmail: userData.userEmail,
            managerId: new mongoose.Types.ObjectId(userData.userId),
            createdAt: new Date(),
          };
          Club.create.mockResolvedValue(mockCreatedClub);

          // Make request to create club
          const response = await request(app)
            .post('/api/clubs')
            .set('Authorization', `Bearer ${managerToken}`)
            .send(clubData);

          // Verify response
          expect(response.status).toBe(201);
          expect(response.body.club).toBeDefined();

          // Verify that the club was created with status 'pending'
          expect(response.body.club.status).toBe('pending');

          // Verify that the managerEmail is set to the logged-in user's email
          expect(response.body.club.managerEmail).toBe(userData.userEmail);

          // Verify Club.create was called with correct data
          expect(Club.create).toHaveBeenCalledWith(
            expect.objectContaining({
              clubName: clubData.clubName,
              description: clubData.description,
              category: clubData.category,
              location: clubData.location,
              bannerImage: clubData.bannerImage,
              membershipFee: clubData.membershipFee,
              status: 'pending',
              managerEmail: userData.userEmail,
              managerId: expect.any(mongoose.Types.ObjectId),
            })
          );

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 32: Club creation validates required fields
  it('Property 32: Club creation validates required fields', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          userName: nonEmptyString(1, 100),
          firebaseUid: fc.uuid(),
        }),
        fc.record({
          clubName: fc.option(nonEmptyString(1, 100), { nil: undefined }),
          description: fc.option(nonEmptyString(1, 500), { nil: undefined }),
          category: fc.option(nonEmptyString(1, 50), { nil: undefined }),
          location: fc.option(nonEmptyString(1, 100), { nil: undefined }),
          bannerImage: fc.option(fc.webUrl(), { nil: undefined }),
          membershipFee: fc.option(fc.nat(10000), { nil: undefined }),
        }),
        async (userData, clubData) => {
          // Generate club manager token
          const managerToken = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock User.findById to return the manager
          User.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(userData.userId),
            name: userData.userName,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Make request to create club
          const response = await request(app)
            .post('/api/clubs')
            .set('Authorization', `Bearer ${managerToken}`)
            .send(clubData);

          // Check if all required fields are present
          const hasAllRequiredFields = 
            clubData.clubName !== undefined &&
            clubData.description !== undefined &&
            clubData.category !== undefined &&
            clubData.location !== undefined &&
            clubData.bannerImage !== undefined;

          if (hasAllRequiredFields) {
            // Should succeed
            expect(response.status).toBe(201);
            expect(response.body.club).toBeDefined();
          } else {
            // Should fail with 400 Bad Request
            expect(response.status).toBe(400);
            expect(response.body.error).toBeDefined();
            expect(response.body.error.toLowerCase()).toContain('required');
          }

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 33: Club creation sets timestamp
  it('Property 33: Club creation sets timestamp', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          userName: nonEmptyString(1, 100),
          firebaseUid: fc.uuid(),
        }),
        fc.record({
          clubName: nonEmptyString(1, 100),
          description: nonEmptyString(1, 500),
          category: nonEmptyString(1, 50),
          location: nonEmptyString(1, 100),
          bannerImage: fc.webUrl(),
          membershipFee: fc.nat(10000),
        }),
        async (userData, clubData) => {
          // Generate club manager token
          const managerToken = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock User.findById to return the manager
          User.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(userData.userId),
            name: userData.userName,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock Club.create with timestamp
          const mockClubId = fc.sample(objectIdString(), 1)[0];
          const createdAt = new Date();
          const mockCreatedClub = {
            _id: new mongoose.Types.ObjectId(mockClubId),
            ...clubData,
            status: 'pending',
            managerEmail: userData.userEmail,
            managerId: new mongoose.Types.ObjectId(userData.userId),
            createdAt: createdAt,
          };
          Club.create.mockResolvedValue(mockCreatedClub);

          // Make request to create club
          const response = await request(app)
            .post('/api/clubs')
            .set('Authorization', `Bearer ${managerToken}`)
            .send(clubData);

          // Verify response
          expect(response.status).toBe(201);
          expect(response.body.club).toBeDefined();

          // Verify that createdAt timestamp is set
          expect(response.body.club.createdAt).toBeDefined();
          expect(new Date(response.body.club.createdAt)).toBeInstanceOf(Date);
          expect(isNaN(new Date(response.body.club.createdAt).getTime())).toBe(false);

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 34: Club update modifies record and timestamp
  it('Property 34: Club update modifies record and timestamp', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          firebaseUid: fc.uuid(),
        }),
        fc.record({
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          description: nonEmptyString(1, 500),
          category: nonEmptyString(1, 50),
          location: nonEmptyString(1, 100),
          bannerImage: fc.webUrl(),
          membershipFee: fc.nat(10000),
        }),
        fc.record({
          newClubName: fc.option(nonEmptyString(1, 100), { nil: undefined }),
          newDescription: fc.option(nonEmptyString(1, 500), { nil: undefined }),
          newLocation: fc.option(nonEmptyString(1, 100), { nil: undefined }),
        }),
        async (userData, existingClub, updates) => {
          // Generate club manager token
          const managerToken = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock existing club
          const originalUpdatedAt = new Date('2024-01-01');
          const mockClub = {
            _id: new mongoose.Types.ObjectId(existingClub.clubId),
            clubName: existingClub.clubName,
            description: existingClub.description,
            category: existingClub.category,
            location: existingClub.location,
            bannerImage: existingClub.bannerImage,
            membershipFee: existingClub.membershipFee,
            status: 'approved',
            managerEmail: userData.userEmail,
            managerId: new mongoose.Types.ObjectId(userData.userId),
            createdAt: new Date('2024-01-01'),
            updatedAt: originalUpdatedAt,
            save: vi.fn().mockImplementation(function() {
              this.updatedAt = new Date();
              return Promise.resolve(this);
            }),
          };

          Club.findById.mockResolvedValue(mockClub);

          // Make request to update club
          const updateData = {};
          if (updates.newClubName !== undefined) updateData.clubName = updates.newClubName;
          if (updates.newDescription !== undefined) updateData.description = updates.newDescription;
          if (updates.newLocation !== undefined) updateData.location = updates.newLocation;

          const response = await request(app)
            .patch(`/api/clubs/${existingClub.clubId}`)
            .set('Authorization', `Bearer ${managerToken}`)
            .send(updateData);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.club).toBeDefined();

          // Verify that the club was updated
          if (updates.newClubName !== undefined) {
            expect(mockClub.clubName).toBe(updates.newClubName);
          }
          if (updates.newDescription !== undefined) {
            expect(mockClub.description).toBe(updates.newDescription);
          }
          if (updates.newLocation !== undefined) {
            expect(mockClub.location).toBe(updates.newLocation);
          }

          // Verify that updatedAt timestamp was set
          expect(mockClub.updatedAt).toBeDefined();
          expect(mockClub.updatedAt.getTime()).toBeGreaterThan(originalUpdatedAt.getTime());

          // Verify save was called
          expect(mockClub.save).toHaveBeenCalled();

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 35: Unauthorized club edit is blocked
  it('Property 35: Unauthorized club edit is blocked', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          ownerId: objectIdString(),
          ownerEmail: fc.emailAddress(),
          ownerFirebaseUid: fc.uuid(),
        }),
        fc.record({
          unauthorizedUserId: objectIdString(),
          unauthorizedUserEmail: fc.emailAddress(),
          unauthorizedUserFirebaseUid: fc.uuid(),
        }),
        fc.record({
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          description: nonEmptyString(1, 500),
          category: nonEmptyString(1, 50),
          location: nonEmptyString(1, 100),
          bannerImage: fc.webUrl(),
          membershipFee: fc.nat(10000),
        }),
        async (ownerData, unauthorizedUserData, clubData) => {
          // Ensure owner and unauthorized user are different
          if (ownerData.ownerEmail === unauthorizedUserData.unauthorizedUserEmail) {
            return true; // Skip this case
          }

          // Generate token for unauthorized user (not admin, not owner)
          const unauthorizedToken = generateToken({
            userId: unauthorizedUserData.unauthorizedUserId,
            email: unauthorizedUserData.unauthorizedUserEmail,
            role: 'clubManager', // Has clubManager role but doesn't own this club
            firebaseUid: unauthorizedUserData.unauthorizedUserFirebaseUid,
          });

          // Mock existing club owned by different user
          const mockClub = {
            _id: new mongoose.Types.ObjectId(clubData.clubId),
            clubName: clubData.clubName,
            description: clubData.description,
            category: clubData.category,
            location: clubData.location,
            bannerImage: clubData.bannerImage,
            membershipFee: clubData.membershipFee,
            status: 'approved',
            managerEmail: ownerData.ownerEmail, // Owned by different user
            managerId: new mongoose.Types.ObjectId(ownerData.ownerId),
            createdAt: new Date(),
            updatedAt: new Date(),
            save: vi.fn(),
          };

          Club.findById.mockResolvedValue(mockClub);

          // Make request to update club with unauthorized user
          const response = await request(app)
            .patch(`/api/clubs/${clubData.clubId}`)
            .set('Authorization', `Bearer ${unauthorizedToken}`)
            .send({ clubName: 'New Name' });

          // Verify response - should be 403 Forbidden
          expect(response.status).toBe(403);
          expect(response.body.error).toBeDefined();
          expect(response.body.error.toLowerCase()).toContain('access denied');

          // Verify that save was NOT called (club was not updated)
          expect(mockClub.save).not.toHaveBeenCalled();

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 60: Club approval updates status to approved
  it('Property 60: Club approval updates status to approved', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          adminUserId: objectIdString(),
          adminEmail: fc.emailAddress(),
          adminFirebaseUid: fc.uuid(),
        }),
        fc.record({
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          description: nonEmptyString(1, 500),
          category: nonEmptyString(1, 50),
          location: nonEmptyString(1, 100),
          bannerImage: fc.webUrl(),
          membershipFee: fc.nat(10000),
          managerEmail: fc.emailAddress(),
          managerId: objectIdString(),
        }),
        async (adminData, clubData) => {
          // Generate admin token
          const adminToken = generateToken({
            userId: adminData.adminUserId,
            email: adminData.adminEmail,
            role: 'admin',
            firebaseUid: adminData.adminFirebaseUid,
          });

          // Mock pending club
          const mockClub = {
            _id: new mongoose.Types.ObjectId(clubData.clubId),
            clubName: clubData.clubName,
            description: clubData.description,
            category: clubData.category,
            location: clubData.location,
            bannerImage: clubData.bannerImage,
            membershipFee: clubData.membershipFee,
            status: 'pending',
            managerEmail: clubData.managerEmail,
            managerId: new mongoose.Types.ObjectId(clubData.managerId),
            createdAt: new Date(),
            updatedAt: new Date(),
            save: vi.fn().mockImplementation(function() {
              return Promise.resolve(this);
            }),
          };

          Club.findById.mockResolvedValue(mockClub);

          // Make request to approve club
          const response = await request(app)
            .patch(`/api/clubs/${clubData.clubId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'approved' });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.club).toBeDefined();
          expect(response.body.club.status).toBe('approved');

          // Verify that the club status was updated to 'approved'
          expect(mockClub.status).toBe('approved');

          // Verify save was called
          expect(mockClub.save).toHaveBeenCalled();

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 61: Club rejection updates status to rejected
  it('Property 61: Club rejection updates status to rejected', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          adminUserId: objectIdString(),
          adminEmail: fc.emailAddress(),
          adminFirebaseUid: fc.uuid(),
        }),
        fc.record({
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          description: nonEmptyString(1, 500),
          category: nonEmptyString(1, 50),
          location: nonEmptyString(1, 100),
          bannerImage: fc.webUrl(),
          membershipFee: fc.nat(10000),
          managerEmail: fc.emailAddress(),
          managerId: objectIdString(),
        }),
        async (adminData, clubData) => {
          // Generate admin token
          const adminToken = generateToken({
            userId: adminData.adminUserId,
            email: adminData.adminEmail,
            role: 'admin',
            firebaseUid: adminData.adminFirebaseUid,
          });

          // Mock pending club
          const mockClub = {
            _id: new mongoose.Types.ObjectId(clubData.clubId),
            clubName: clubData.clubName,
            description: clubData.description,
            category: clubData.category,
            location: clubData.location,
            bannerImage: clubData.bannerImage,
            membershipFee: clubData.membershipFee,
            status: 'pending',
            managerEmail: clubData.managerEmail,
            managerId: new mongoose.Types.ObjectId(clubData.managerId),
            createdAt: new Date(),
            updatedAt: new Date(),
            save: vi.fn().mockImplementation(function() {
              return Promise.resolve(this);
            }),
          };

          Club.findById.mockResolvedValue(mockClub);

          // Make request to reject club
          const response = await request(app)
            .patch(`/api/clubs/${clubData.clubId}/status`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'rejected' });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.club).toBeDefined();
          expect(response.body.club.status).toBe('rejected');

          // Verify that the club status was updated to 'rejected'
          expect(mockClub.status).toBe('rejected');

          // Verify save was called
          expect(mockClub.save).toHaveBeenCalled();

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 62: Club status filter works correctly
  it('Property 62: Club status filter works correctly', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          adminUserId: objectIdString(),
          adminEmail: fc.emailAddress(),
          adminFirebaseUid: fc.uuid(),
        }),
        fc.array(
          fc.record({
            _id: objectIdString(),
            clubName: nonEmptyString(1, 100),
            description: nonEmptyString(1, 500),
            category: nonEmptyString(1, 50),
            location: nonEmptyString(1, 100),
            bannerImage: fc.webUrl(),
            membershipFee: fc.nat(10000),
            status: fc.constantFrom('pending', 'approved', 'rejected'),
            managerEmail: fc.emailAddress(),
            managerId: objectIdString(),
            createdAt: fc.date(),
            updatedAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        fc.constantFrom('pending', 'approved', 'rejected'),
        async (adminData, allClubs, statusFilter) => {
          // Generate admin token
          const adminToken = generateToken({
            userId: adminData.adminUserId,
            email: adminData.adminEmail,
            role: 'admin',
            firebaseUid: adminData.adminFirebaseUid,
          });

          // Filter clubs by status
          const matchingClubs = allClubs.filter(club => club.status === statusFilter);

          // Mock Club.find to return matching clubs
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(matchingClubs.map(club => ({
              ...club,
              _id: new mongoose.Types.ObjectId(club._id),
              memberCount: 0,
              eventCount: 0,
            }))),
          };
          Club.find.mockReturnValue(mockQuery);

          // Make request with status filter (admin only)
          const response = await request(app)
            .get('/api/clubs')
            .set('Authorization', `Bearer ${adminToken}`)
            .query({ status: statusFilter });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.clubs).toBeDefined();
          expect(Array.isArray(response.body.clubs)).toBe(true);

          // Verify that Club.find was called with status query
          expect(Club.find).toHaveBeenCalledWith(
            expect.objectContaining({
              status: statusFilter
            })
          );

          // All returned clubs should have the selected status
          response.body.clubs.forEach(club => {
            expect(club.status).toBe(statusFilter);
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);
});
