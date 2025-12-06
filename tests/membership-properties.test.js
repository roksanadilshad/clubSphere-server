import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fc from 'fast-check';
import request from 'supertest';
import express from 'express';
import mongoose from 'mongoose';

// Mock Membership model
vi.mock('../models/Membership.js', () => {
  return {
    default: {
      find: vi.fn(),
      findOne: vi.fn(),
      findById: vi.fn(),
      create: vi.fn(),
    },
  };
});

// Mock Club model
vi.mock('../models/Club.js', () => {
  return {
    default: {
      findById: vi.fn(),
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

// Import after mocking
import {
  getAllMemberships,
  createMembership,
  updateMembership,
  getMyClubs
} from '../controllers/membershipController.js';
import { generateToken } from '../utils/jwt.js';
import authMiddleware from '../middleware/authMiddleware.js';
import roleMiddleware from '../middleware/roleMiddleware.js';
import Membership from '../models/Membership.js';
import Club from '../models/Club.js';
import User from '../models/User.js';

describe('Membership Operations Property-Based Tests', () => {
  let app;

  beforeEach(() => {
    // Set up JWT secret for tests
    process.env.JWT_SECRET = 'test_secret_key_for_property_testing';

    // Create Express app
    app = express();
    app.use(express.json());
    
    // Add membership routes
    app.get('/api/memberships', authMiddleware, getAllMemberships);
    app.post('/api/memberships', authMiddleware, createMembership);
    app.patch('/api/memberships/:id', authMiddleware, updateMembership);
    app.get('/api/memberships/my-clubs', authMiddleware, getMyClubs);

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

  // Feature: clubsphere-membership-management, Property 15: Successful payment creates active membership
  it('Property 15: Successful payment creates active membership', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          userName: nonEmptyString(1, 100),
          firebaseUid: fc.uuid(),
        }),
        fc.record({
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          membershipFee: fc.integer({ min: 1, max: 10000 }), // Paid club
          status: fc.constant('approved'),
        }),
        fc.string({ minLength: 20, maxLength: 50 }), // paymentIntentId
        async (userData, clubData, paymentIntentId) => {
          // Generate member token
          const memberToken = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'member',
            firebaseUid: userData.firebaseUid,
          });

          // Mock User.findById
          User.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(userData.userId),
            name: userData.userName,
            email: userData.userEmail,
            role: 'member',
            firebaseUid: userData.firebaseUid,
          });

          // Mock Club.findById
          Club.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(clubData.clubId),
            clubName: clubData.clubName,
            membershipFee: clubData.membershipFee,
            status: clubData.status,
          });

          // Mock Membership.findOne (no existing membership)
          Membership.findOne.mockResolvedValue(null);

          // Mock Membership.create
          const mockMembershipId = fc.sample(objectIdString(), 1)[0];
          const mockMembership = {
            _id: new mongoose.Types.ObjectId(mockMembershipId),
            userEmail: userData.userEmail,
            userId: new mongoose.Types.ObjectId(userData.userId),
            clubId: new mongoose.Types.ObjectId(clubData.clubId),
            status: 'active', // Should be active with payment
            paymentId: paymentIntentId,
            joinedAt: new Date(),
            populate: vi.fn().mockImplementation(function() {
              this.userId = {
                _id: new mongoose.Types.ObjectId(userData.userId),
                name: userData.userName,
                email: userData.userEmail,
              };
              this.clubId = {
                _id: new mongoose.Types.ObjectId(clubData.clubId),
                clubName: clubData.clubName,
                membershipFee: clubData.membershipFee,
              };
              return Promise.resolve(this);
            }),
          };
          Membership.create.mockResolvedValue(mockMembership);

          // Make request to create membership with payment
          const response = await request(app)
            .post('/api/memberships')
            .set('Authorization', `Bearer ${memberToken}`)
            .send({
              clubId: clubData.clubId,
              paymentIntentId: paymentIntentId,
            });

          // Verify response
          expect(response.status).toBe(201);
          expect(response.body.membership).toBeDefined();

          // Verify that membership was created with status 'active'
          expect(response.body.membership.status).toBe('active');

          // Verify that payment reference is stored
          expect(response.body.membership.paymentId).toBe(paymentIntentId);

          // Verify Membership.create was called with correct data
          expect(Membership.create).toHaveBeenCalledWith(
            expect.objectContaining({
              userEmail: userData.userEmail,
              userId: expect.any(mongoose.Types.ObjectId),
              clubId: clubData.clubId,
              status: 'active',
              paymentId: paymentIntentId,
            })
          );

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 16: Free club join creates membership without payment
  it('Property 16: Free club join creates membership without payment', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          userName: nonEmptyString(1, 100),
          firebaseUid: fc.uuid(),
        }),
        fc.record({
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          membershipFee: fc.constant(0), // Free club
          status: fc.constant('approved'),
        }),
        async (userData, clubData) => {
          // Generate member token
          const memberToken = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'member',
            firebaseUid: userData.firebaseUid,
          });

          // Mock User.findById
          User.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(userData.userId),
            name: userData.userName,
            email: userData.userEmail,
            role: 'member',
            firebaseUid: userData.firebaseUid,
          });

          // Mock Club.findById
          Club.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(clubData.clubId),
            clubName: clubData.clubName,
            membershipFee: clubData.membershipFee,
            status: clubData.status,
          });

          // Mock Membership.findOne (no existing membership)
          Membership.findOne.mockResolvedValue(null);

          // Mock Membership.create
          const mockMembershipId = fc.sample(objectIdString(), 1)[0];
          const mockMembership = {
            _id: new mongoose.Types.ObjectId(mockMembershipId),
            userEmail: userData.userEmail,
            userId: new mongoose.Types.ObjectId(userData.userId),
            clubId: new mongoose.Types.ObjectId(clubData.clubId),
            status: 'active', // Should be active immediately for free clubs
            paymentId: undefined,
            joinedAt: new Date(),
            populate: vi.fn().mockImplementation(function() {
              this.userId = {
                _id: new mongoose.Types.ObjectId(userData.userId),
                name: userData.userName,
                email: userData.userEmail,
              };
              this.clubId = {
                _id: new mongoose.Types.ObjectId(clubData.clubId),
                clubName: clubData.clubName,
                membershipFee: clubData.membershipFee,
              };
              return Promise.resolve(this);
            }),
          };
          Membership.create.mockResolvedValue(mockMembership);

          // Make request to create membership without payment
          const response = await request(app)
            .post('/api/memberships')
            .set('Authorization', `Bearer ${memberToken}`)
            .send({
              clubId: clubData.clubId,
              // No paymentIntentId for free club
            });

          // Verify response
          expect(response.status).toBe(201);
          expect(response.body.membership).toBeDefined();

          // Verify that membership was created with status 'active' immediately
          expect(response.body.membership.status).toBe('active');

          // Verify that no payment ID is stored
          expect(response.body.membership.paymentId).toBeUndefined();

          // Verify Membership.create was called with correct data
          expect(Membership.create).toHaveBeenCalledWith(
            expect.objectContaining({
              userEmail: userData.userEmail,
              userId: expect.any(mongoose.Types.ObjectId),
              clubId: clubData.clubId,
              status: 'active',
              paymentId: undefined,
            })
          );

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 17: Duplicate membership prevention
  it('Property 17: Duplicate membership prevention', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          userName: nonEmptyString(1, 100),
          firebaseUid: fc.uuid(),
        }),
        fc.record({
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          membershipFee: fc.nat(10000),
          status: fc.constant('approved'),
        }),
        async (userData, clubData) => {
          // Generate member token
          const memberToken = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'member',
            firebaseUid: userData.firebaseUid,
          });

          // Mock User.findById
          User.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(userData.userId),
            name: userData.userName,
            email: userData.userEmail,
            role: 'member',
            firebaseUid: userData.firebaseUid,
          });

          // Mock Club.findById
          Club.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(clubData.clubId),
            clubName: clubData.clubName,
            membershipFee: clubData.membershipFee,
            status: clubData.status,
          });

          // Mock Membership.findOne - return existing active membership
          const existingMembershipId = fc.sample(objectIdString(), 1)[0];
          Membership.findOne.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(existingMembershipId),
            userEmail: userData.userEmail,
            userId: new mongoose.Types.ObjectId(userData.userId),
            clubId: new mongoose.Types.ObjectId(clubData.clubId),
            status: 'active',
            joinedAt: new Date(),
          });

          // Make request to create duplicate membership
          const response = await request(app)
            .post('/api/memberships')
            .set('Authorization', `Bearer ${memberToken}`)
            .send({
              clubId: clubData.clubId,
            });

          // Verify response - should be 400 Bad Request
          expect(response.status).toBe(400);
          expect(response.body.error).toBeDefined();
          expect(response.body.error.toLowerCase()).toContain('already');
          expect(response.body.error.toLowerCase()).toContain('member');

          // Verify Membership.create was NOT called
          expect(Membership.create).not.toHaveBeenCalled();

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 28: My Clubs displays user's active memberships
  it('Property 28: My Clubs displays user\'s active memberships', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          userName: nonEmptyString(1, 100),
          firebaseUid: fc.uuid(),
        }),
        fc.array(
          fc.record({
            membershipId: objectIdString(),
            clubId: objectIdString(),
            clubName: nonEmptyString(1, 100),
            description: nonEmptyString(1, 500),
            category: nonEmptyString(1, 50),
            location: nonEmptyString(1, 100),
            bannerImage: fc.webUrl(),
            membershipFee: fc.nat(10000),
            managerEmail: fc.emailAddress(),
            status: fc.constantFrom('active', 'expired', 'pendingPayment'),
            joinedAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        async (userData, allMemberships) => {
          // Generate member token
          const memberToken = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'member',
            firebaseUid: userData.firebaseUid,
          });

          // Mock User.findById
          User.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(userData.userId),
            name: userData.userName,
            email: userData.userEmail,
            role: 'member',
            firebaseUid: userData.firebaseUid,
          });

          // Filter to only active memberships
          const activeMemberships = allMemberships.filter(m => m.status === 'active');

          // Mock Membership.find to return only active memberships
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(activeMemberships.map(membership => ({
              _id: new mongoose.Types.ObjectId(membership.membershipId),
              userId: new mongoose.Types.ObjectId(userData.userId),
              userEmail: userData.userEmail,
              clubId: {
                _id: new mongoose.Types.ObjectId(membership.clubId),
                clubName: membership.clubName,
                description: membership.description,
                category: membership.category,
                location: membership.location,
                bannerImage: membership.bannerImage,
                membershipFee: membership.membershipFee,
                managerEmail: membership.managerEmail,
              },
              status: membership.status,
              joinedAt: membership.joinedAt,
            }))),
          };
          Membership.find.mockReturnValue(mockQuery);

          // Make request to get my clubs
          const response = await request(app)
            .get('/api/memberships/my-clubs')
            .set('Authorization', `Bearer ${memberToken}`);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.clubs).toBeDefined();
          expect(Array.isArray(response.body.clubs)).toBe(true);

          // Verify that Membership.find was called with correct query
          expect(Membership.find).toHaveBeenCalledWith(
            expect.objectContaining({
              userId: expect.any(mongoose.Types.ObjectId),
              status: 'active',
            })
          );

          // All returned clubs should be from active memberships
          expect(response.body.clubs.length).toBe(activeMemberships.length);
          response.body.clubs.forEach(club => {
            expect(club.status).toBe('active');
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 36: Club members display shows only manager's club members
  it('Property 36: Club members display shows only manager\'s club members', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          managerId: objectIdString(),
          managerEmail: fc.emailAddress(),
          managerName: nonEmptyString(1, 100),
          firebaseUid: fc.uuid(),
        }),
        fc.array(
          fc.record({
            clubId: objectIdString(),
            clubName: nonEmptyString(1, 100),
            managerEmail: fc.emailAddress(),
          }),
          { minLength: 1, maxLength: 10 }
        ),
        fc.array(
          fc.record({
            membershipId: objectIdString(),
            userId: objectIdString(),
            userName: nonEmptyString(1, 100),
            userEmail: fc.emailAddress(),
            clubId: objectIdString(),
            status: fc.constantFrom('active', 'expired', 'pendingPayment'),
            joinedAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        async (managerData, allClubs, allMemberships) => {
          // Assign some clubs to the manager
          const managerClubs = allClubs.slice(0, Math.ceil(allClubs.length / 2)).map(club => ({
            ...club,
            managerEmail: managerData.managerEmail,
          }));
          const managerClubIds = managerClubs.map(c => c.clubId);

          // Filter memberships to only those for manager's clubs
          const managerClubMemberships = allMemberships.filter(m =>
            managerClubIds.includes(m.clubId)
          );

          // Generate club manager token
          const managerToken = generateToken({
            userId: managerData.managerId,
            email: managerData.managerEmail,
            role: 'clubManager',
            firebaseUid: managerData.firebaseUid,
          });

          // Mock Membership.find to return only memberships for manager's clubs
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(managerClubMemberships.map(membership => ({
              _id: new mongoose.Types.ObjectId(membership.membershipId),
              userId: {
                _id: new mongoose.Types.ObjectId(membership.userId),
                name: membership.userName,
                email: membership.userEmail,
              },
              userEmail: membership.userEmail,
              clubId: {
                _id: new mongoose.Types.ObjectId(membership.clubId),
                clubName: managerClubs.find(c => c.clubId === membership.clubId)?.clubName || 'Test Club',
              },
              status: membership.status,
              joinedAt: membership.joinedAt,
            }))),
          };
          Membership.find.mockReturnValue(mockQuery);

          // Make request to get all memberships (filtered by clubId in query)
          const response = await request(app)
            .get('/api/memberships')
            .set('Authorization', `Bearer ${managerToken}`)
            .query({ clubId: managerClubIds[0] || 'test' });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.memberships).toBeDefined();
          expect(Array.isArray(response.body.memberships)).toBe(true);

          // All returned memberships should be for the specified club
          response.body.memberships.forEach(membership => {
            expect(managerClubIds).toContain(membership.clubId.toString());
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 37: Club members display includes all required fields
  it('Property 37: Club members display includes all required fields', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          firebaseUid: fc.uuid(),
        }),
        fc.array(
          fc.record({
            membershipId: objectIdString(),
            userId: objectIdString(),
            userName: nonEmptyString(1, 100),
            userEmail: fc.emailAddress(),
            photoURL: fc.option(fc.webUrl(), { nil: '' }),
            clubId: objectIdString(),
            clubName: nonEmptyString(1, 100),
            status: fc.constantFrom('active', 'expired', 'pendingPayment'),
            joinedAt: fc.date(),
          }),
          { minLength: 1, maxLength: 20 }
        ),
        async (userData, memberships) => {
          // Generate token
          const token = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock Membership.find
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(memberships.map(membership => ({
              _id: new mongoose.Types.ObjectId(membership.membershipId),
              userId: {
                _id: new mongoose.Types.ObjectId(membership.userId),
                name: membership.userName,
                email: membership.userEmail,
                photoURL: membership.photoURL,
              },
              userEmail: membership.userEmail,
              clubId: {
                _id: new mongoose.Types.ObjectId(membership.clubId),
                clubName: membership.clubName,
              },
              status: membership.status,
              joinedAt: membership.joinedAt,
            }))),
          };
          Membership.find.mockReturnValue(mockQuery);

          // Make request to get memberships
          const response = await request(app)
            .get('/api/memberships')
            .set('Authorization', `Bearer ${token}`);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.memberships).toBeDefined();
          expect(Array.isArray(response.body.memberships)).toBe(true);

          // Verify that each membership has all required fields
          response.body.memberships.forEach((membership, index) => {
            expect(membership).toHaveProperty('userName');
            expect(membership).toHaveProperty('userEmail');
            expect(membership).toHaveProperty('status');
            expect(membership).toHaveProperty('joinedAt');

            // Verify the data matches
            expect(membership.userName).toBe(memberships[index].userName);
            expect(membership.userEmail).toBe(memberships[index].userEmail);
            expect(membership.status).toBe(memberships[index].status);
            expect(new Date(membership.joinedAt)).toBeInstanceOf(Date);
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 38: Membership status filter works correctly
  it('Property 38: Membership status filter works correctly', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          firebaseUid: fc.uuid(),
        }),
        fc.array(
          fc.record({
            membershipId: objectIdString(),
            userId: objectIdString(),
            userName: nonEmptyString(1, 100),
            userEmail: fc.emailAddress(),
            clubId: objectIdString(),
            clubName: nonEmptyString(1, 100),
            status: fc.constantFrom('active', 'expired', 'pendingPayment'),
            joinedAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        fc.constantFrom('active', 'expired', 'pendingPayment'),
        async (userData, allMemberships, selectedStatus) => {
          // Generate token
          const token = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Filter memberships by selected status
          const filteredMemberships = allMemberships.filter(m => m.status === selectedStatus);

          // Mock Membership.find
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(filteredMemberships.map(membership => ({
              _id: new mongoose.Types.ObjectId(membership.membershipId),
              userId: {
                _id: new mongoose.Types.ObjectId(membership.userId),
                name: membership.userName,
                email: membership.userEmail,
              },
              userEmail: membership.userEmail,
              clubId: {
                _id: new mongoose.Types.ObjectId(membership.clubId),
                clubName: membership.clubName,
              },
              status: membership.status,
              joinedAt: membership.joinedAt,
            }))),
          };
          Membership.find.mockReturnValue(mockQuery);

          // Make request with status filter
          const response = await request(app)
            .get('/api/memberships')
            .set('Authorization', `Bearer ${token}`)
            .query({ status: selectedStatus });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.memberships).toBeDefined();
          expect(Array.isArray(response.body.memberships)).toBe(true);

          // Verify that Membership.find was called with status query
          expect(Membership.find).toHaveBeenCalledWith(
            expect.objectContaining({
              status: selectedStatus,
            })
          );

          // All returned memberships should have the selected status
          response.body.memberships.forEach(membership => {
            expect(membership.status).toBe(selectedStatus);
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 39: Manual membership expiration updates status
  it('Property 39: Manual membership expiration updates status', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          managerId: objectIdString(),
          managerEmail: fc.emailAddress(),
          firebaseUid: fc.uuid(),
        }),
        fc.record({
          membershipId: objectIdString(),
          userId: objectIdString(),
          userName: nonEmptyString(1, 100),
          userEmail: fc.emailAddress(),
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          currentStatus: fc.constantFrom('active', 'pendingPayment'),
        }),
        async (managerData, membershipData) => {
          // Generate club manager token
          const managerToken = generateToken({
            userId: managerData.managerId,
            email: managerData.managerEmail,
            role: 'clubManager',
            firebaseUid: managerData.firebaseUid,
          });

          // Mock membership with chainable populate
          const mockMembership = {
            _id: new mongoose.Types.ObjectId(membershipData.membershipId),
            userId: new mongoose.Types.ObjectId(membershipData.userId),
            userEmail: membershipData.userEmail,
            clubId: {
              _id: new mongoose.Types.ObjectId(membershipData.clubId),
              clubName: membershipData.clubName,
              managerEmail: managerData.managerEmail, // Manager owns this club
            },
            status: membershipData.currentStatus,
            joinedAt: new Date(),
            save: vi.fn().mockImplementation(function() {
              return Promise.resolve(this);
            }),
            populate: vi.fn().mockImplementation(function(field, select) {
              if (field === 'userId') {
                this.userId = {
                  _id: new mongoose.Types.ObjectId(membershipData.userId),
                  name: membershipData.userName,
                  email: membershipData.userEmail,
                };
              }
              return Promise.resolve(this);
            }),
          };

          // Mock Membership.findById to return an object with populate method
          Membership.findById.mockReturnValue({
            populate: vi.fn().mockResolvedValue(mockMembership),
          });

          // Make request to update membership status to expired
          const response = await request(app)
            .patch(`/api/memberships/${membershipData.membershipId}`)
            .set('Authorization', `Bearer ${managerToken}`)
            .send({ status: 'expired' });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.membership).toBeDefined();

          // Verify that membership status was updated to 'expired'
          expect(mockMembership.status).toBe('expired');
          expect(response.body.membership.status).toBe('expired');

          // Verify save was called
          expect(mockMembership.save).toHaveBeenCalled();

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);
});
