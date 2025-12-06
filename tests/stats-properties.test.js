import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fc from 'fast-check';
import request from 'supertest';
import express from 'express';
import mongoose from 'mongoose';

// Mock all models
vi.mock('../models/User.js', () => ({
  default: {
    countDocuments: vi.fn(),
  },
}));

vi.mock('../models/Club.js', () => ({
  default: {
    countDocuments: vi.fn(),
    aggregate: vi.fn(),
    find: vi.fn(),
  },
}));

vi.mock('../models/Membership.js', () => ({
  default: {
    countDocuments: vi.fn(),
  },
}));

vi.mock('../models/Event.js', () => ({
  default: {
    countDocuments: vi.fn(),
  },
}));

vi.mock('../models/EventRegistration.js', () => ({
  default: {
    countDocuments: vi.fn(),
    aggregate: vi.fn(),
  },
}));

vi.mock('../models/Payment.js', () => ({
  default: {
    aggregate: vi.fn(),
  },
}));

// Import after mocking
import { getAdminStats, getManagerStats, getMemberStats } from '../controllers/statsController.js';
import { generateToken } from '../utils/jwt.js';
import authMiddleware from '../middleware/authMiddleware.js';
import roleMiddleware from '../middleware/roleMiddleware.js';
import User from '../models/User.js';
import Club from '../models/Club.js';
import Membership from '../models/Membership.js';
import Event from '../models/Event.js';
import EventRegistration from '../models/EventRegistration.js';
import Payment from '../models/Payment.js';

describe('Statistics Property-Based Tests', () => {
  let app;

  beforeEach(() => {
    // Set up JWT secret for tests
    process.env.JWT_SECRET = 'test_secret_key_for_property_testing';

    // Create Express app
    app = express();
    app.use(express.json());
    
    // Add stats routes
    app.get('/api/stats/admin', authMiddleware, roleMiddleware(['admin']), getAdminStats);
    app.get('/api/stats/manager', authMiddleware, roleMiddleware(['clubManager']), getManagerStats);
    app.get('/api/stats/member', authMiddleware, getMemberStats);

    // Clear all mocks
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  // Feature: clubsphere-membership-management, Property 27: Member dashboard displays accurate statistics
  it('Property 27: Member dashboard displays accurate statistics', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: fc.string({ minLength: 24, maxLength: 24 }).map(s => 
            s.split('').map(c => '0123456789abcdef'[c.charCodeAt(0) % 16]).join('')
          ),
          email: fc.emailAddress(),
          clubsJoined: fc.nat(50),
          eventsRegistered: fc.nat(100),
          upcomingEventsCount: fc.nat(10),
        }),
        async (testData) => {
          // Generate a valid JWT token for member
          const token = generateToken({
            userId: testData.userId,
            email: testData.email,
            role: 'member',
            firebaseUid: fc.sample(fc.uuid(), 1)[0],
          });

          // Mock the database responses
          const userObjectId = new mongoose.Types.ObjectId(testData.userId);
          
          // Mock active memberships count
          Membership.countDocuments.mockImplementation((query) => {
            if (query.userId && query.userId.equals(userObjectId) && query.status === 'active') {
              return Promise.resolve(testData.clubsJoined);
            }
            return Promise.resolve(0);
          });

          // Mock event registrations count
          EventRegistration.countDocuments.mockImplementation((query) => {
            if (query.userId && query.userId.equals(userObjectId) && query.status === 'registered') {
              return Promise.resolve(testData.eventsRegistered);
            }
            return Promise.resolve(0);
          });

          // Mock upcoming events aggregation
          const upcomingEvents = Array.from({ length: testData.upcomingEventsCount }, (_, i) => ({
            eventId: new mongoose.Types.ObjectId(),
            title: `Event ${i + 1}`,
            eventDate: new Date(Date.now() + (i + 1) * 86400000), // Future dates
            location: `Location ${i + 1}`,
            clubName: `Club ${i + 1}`,
            isPaid: i % 2 === 0,
            eventFee: i % 2 === 0 ? (i + 1) * 10 : 0,
          }));

          EventRegistration.aggregate.mockResolvedValue(upcomingEvents);

          // Make request to member stats endpoint
          const response = await request(app)
            .get('/api/stats/member')
            .set('Authorization', `Bearer ${token}`);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body).toBeDefined();

          // Verify that the statistics are accurate
          expect(response.body.clubsJoined).toBe(testData.clubsJoined);
          expect(response.body.eventsRegistered).toBe(testData.eventsRegistered);
          expect(response.body.upcomingEvents).toBeDefined();
          expect(Array.isArray(response.body.upcomingEvents)).toBe(true);
          expect(response.body.upcomingEvents.length).toBe(testData.upcomingEventsCount);

          // Verify that all required fields are present
          expect(response.body).toHaveProperty('clubsJoined');
          expect(response.body).toHaveProperty('eventsRegistered');
          expect(response.body).toHaveProperty('upcomingEvents');
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 51: Manager dashboard displays accurate statistics
  it('Property 51: Manager dashboard displays accurate statistics', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          email: fc.emailAddress(),
          clubsManaged: fc.nat(20),
          totalMembers: fc.nat(500),
          totalEvents: fc.nat(100),
          totalRevenue: fc.nat(100000),
        }),
        async (testData) => {
          // Generate a valid JWT token for club manager
          const token = generateToken({
            userId: fc.sample(fc.string({ minLength: 24, maxLength: 24 }).map(s => 
              s.split('').map(c => '0123456789abcdef'[c.charCodeAt(0) % 16]).join('')
            ), 1)[0],
            email: testData.email,
            role: 'clubManager',
            firebaseUid: fc.sample(fc.uuid(), 1)[0],
          });

          // Mock clubs managed count
          Club.countDocuments.mockImplementation((query) => {
            if (query.managerEmail === testData.email) {
              return Promise.resolve(testData.clubsManaged);
            }
            return Promise.resolve(0);
          });

          // Mock finding managed clubs
          const managedClubIds = Array.from({ length: testData.clubsManaged }, () => 
            new mongoose.Types.ObjectId()
          );
          Club.find.mockReturnValue({
            select: vi.fn().mockResolvedValue(
              managedClubIds.map(id => ({ _id: id }))
            ),
          });

          // Mock total members count
          Membership.countDocuments.mockImplementation((query) => {
            if (query.clubId && query.clubId.$in && query.status === 'active') {
              return Promise.resolve(testData.totalMembers);
            }
            return Promise.resolve(0);
          });

          // Mock total events count
          Event.countDocuments.mockImplementation((query) => {
            if (query.clubId && query.clubId.$in) {
              return Promise.resolve(testData.totalEvents);
            }
            return Promise.resolve(0);
          });

          // Mock revenue aggregation
          Payment.aggregate.mockImplementation((pipeline) => {
            // Check if this is the revenue aggregation
            const matchStage = pipeline.find(stage => stage.$match);
            if (matchStage && matchStage.$match.status === 'succeeded') {
              return Promise.resolve([{ totalRevenue: testData.totalRevenue }]);
            }
            return Promise.resolve([]);
          });

          // Make request to manager stats endpoint
          const response = await request(app)
            .get('/api/stats/manager')
            .set('Authorization', `Bearer ${token}`);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body).toBeDefined();

          // Verify that the statistics are accurate
          expect(response.body.clubsManaged).toBe(testData.clubsManaged);
          expect(response.body.totalMembers).toBe(testData.totalMembers);
          expect(response.body.totalEvents).toBe(testData.totalEvents);
          expect(response.body.totalRevenue).toBe(testData.totalRevenue);

          // Verify that all required fields are present
          expect(response.body).toHaveProperty('clubsManaged');
          expect(response.body).toHaveProperty('totalMembers');
          expect(response.body).toHaveProperty('totalEvents');
          expect(response.body).toHaveProperty('totalRevenue');
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 55: Admin dashboard displays platform statistics
  it('Property 55: Admin dashboard displays platform statistics', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          totalUsers: fc.nat(10000),
          pendingClubs: fc.nat(50),
          approvedClubs: fc.nat(500),
          rejectedClubs: fc.nat(100),
          totalMemberships: fc.nat(5000),
          totalEvents: fc.nat(1000),
          totalPayments: fc.nat(1000000),
        }),
        async (testData) => {
          // Generate a valid JWT token for admin
          const token = generateToken({
            userId: fc.sample(fc.string({ minLength: 24, maxLength: 24 }).map(s => 
              s.split('').map(c => '0123456789abcdef'[c.charCodeAt(0) % 16]).join('')
            ), 1)[0],
            email: fc.sample(fc.emailAddress(), 1)[0],
            role: 'admin',
            firebaseUid: fc.sample(fc.uuid(), 1)[0],
          });

          // Mock total users count
          User.countDocuments.mockResolvedValue(testData.totalUsers);

          // Mock clubs by status aggregation
          Club.aggregate.mockResolvedValue([
            { _id: 'pending', count: testData.pendingClubs },
            { _id: 'approved', count: testData.approvedClubs },
            { _id: 'rejected', count: testData.rejectedClubs },
          ]);

          // Mock total memberships count
          Membership.countDocuments.mockResolvedValue(testData.totalMemberships);

          // Mock total events count
          Event.countDocuments.mockResolvedValue(testData.totalEvents);

          // Mock payment aggregation for total amount
          Payment.aggregate.mockImplementation((pipeline) => {
            // Check if this is the total payment aggregation
            const matchStage = pipeline.find(stage => stage.$match);
            if (matchStage && matchStage.$match.status === 'succeeded') {
              const groupStage = pipeline.find(stage => stage.$group);
              if (groupStage && groupStage.$group.totalAmount) {
                return Promise.resolve([{ totalAmount: testData.totalPayments }]);
              }
              // This is the payments over time aggregation
              return Promise.resolve([]);
            }
            return Promise.resolve([]);
          });

          // Make request to admin stats endpoint
          const response = await request(app)
            .get('/api/stats/admin')
            .set('Authorization', `Bearer ${token}`);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body).toBeDefined();

          // Verify that the statistics are accurate
          expect(response.body.totalUsers).toBe(testData.totalUsers);
          expect(response.body.totalClubs).toBeDefined();
          expect(response.body.totalClubs.pending).toBe(testData.pendingClubs);
          expect(response.body.totalClubs.approved).toBe(testData.approvedClubs);
          expect(response.body.totalClubs.rejected).toBe(testData.rejectedClubs);
          expect(response.body.totalMemberships).toBe(testData.totalMemberships);
          expect(response.body.totalEvents).toBe(testData.totalEvents);
          expect(response.body.totalPayments).toBe(testData.totalPayments);

          // Verify that all required fields are present
          expect(response.body).toHaveProperty('totalUsers');
          expect(response.body).toHaveProperty('totalClubs');
          expect(response.body).toHaveProperty('totalMemberships');
          expect(response.body).toHaveProperty('totalEvents');
          expect(response.body).toHaveProperty('totalPayments');
          expect(response.body).toHaveProperty('paymentsOverTime');
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 66: Total revenue calculation is accurate
  it('Property 66: Total revenue calculation is accurate', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            amount: fc.nat(10000),
            status: fc.constantFrom('succeeded', 'failed', 'pending'),
          }),
          { minLength: 0, maxLength: 100 }
        ),
        async (payments) => {
          // Calculate expected total (only succeeded payments)
          const expectedTotal = payments
            .filter(p => p.status === 'succeeded')
            .reduce((sum, p) => sum + p.amount, 0);

          // Generate a valid JWT token for admin
          const token = generateToken({
            userId: fc.sample(fc.string({ minLength: 24, maxLength: 24 }).map(s => 
              s.split('').map(c => '0123456789abcdef'[c.charCodeAt(0) % 16]).join('')
            ), 1)[0],
            email: fc.sample(fc.emailAddress(), 1)[0],
            role: 'admin',
            firebaseUid: fc.sample(fc.uuid(), 1)[0],
          });

          // Mock all the other stats (we only care about payment total for this property)
          User.countDocuments.mockResolvedValue(0);
          Club.aggregate.mockResolvedValue([]);
          Membership.countDocuments.mockResolvedValue(0);
          Event.countDocuments.mockResolvedValue(0);

          // Mock payment aggregation to return our calculated total
          Payment.aggregate.mockImplementation((pipeline) => {
            const matchStage = pipeline.find(stage => stage.$match);
            if (matchStage && matchStage.$match.status === 'succeeded') {
              const groupStage = pipeline.find(stage => stage.$group);
              if (groupStage && groupStage.$group.totalAmount) {
                // This is the total payment aggregation
                return Promise.resolve(
                  expectedTotal > 0 ? [{ totalAmount: expectedTotal }] : []
                );
              }
              // This is the payments over time aggregation
              return Promise.resolve([]);
            }
            return Promise.resolve([]);
          });

          // Make request to admin stats endpoint
          const response = await request(app)
            .get('/api/stats/admin')
            .set('Authorization', `Bearer ${token}`);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body).toBeDefined();

          // Verify that the total revenue calculation is accurate
          // It should equal the sum of all succeeded payment amounts
          expect(response.body.totalPayments).toBe(expectedTotal);

          // Additional verification: if there are no succeeded payments, total should be 0
          const hasSucceededPayments = payments.some(p => p.status === 'succeeded');
          if (!hasSucceededPayments) {
            expect(response.body.totalPayments).toBe(0);
          }
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);
});
