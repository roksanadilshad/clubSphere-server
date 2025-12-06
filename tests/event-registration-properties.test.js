import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fc from 'fast-check';
import request from 'supertest';
import express from 'express';
import mongoose from 'mongoose';

// Mock EventRegistration model
vi.mock('../models/EventRegistration.js', () => {
  return {
    default: {
      find: vi.fn(),
      findOne: vi.fn(),
      findById: vi.fn(),
      create: vi.fn(),
      countDocuments: vi.fn(),
    },
  };
});

// Mock Event model
vi.mock('../models/Event.js', () => {
  return {
    default: {
      findById: vi.fn(),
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
  getAllEventRegistrations,
  createEventRegistration,
  getMyEvents
} from '../controllers/eventRegistrationController.js';
import { generateToken } from '../utils/jwt.js';
import authMiddleware from '../middleware/authMiddleware.js';
import EventRegistration from '../models/EventRegistration.js';
import Event from '../models/Event.js';
import Club from '../models/Club.js';
import User from '../models/User.js';

describe('Event Registration Operations Property-Based Tests', () => {
  let app;

  beforeEach(() => {
    // Set up JWT secret for tests
    process.env.JWT_SECRET = 'test_secret_key_for_property_testing';

    // Create Express app
    app = express();
    app.use(express.json());
    
    // Add event registration routes
    app.get('/api/event-registrations/my-events', authMiddleware, getMyEvents);
    app.get('/api/event-registrations', authMiddleware, getAllEventRegistrations);
    app.post('/api/event-registrations', authMiddleware, createEventRegistration);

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

  // Feature: clubsphere-membership-management, Property 25: Free event registration creates record immediately
  it('Property 25: Free event registration creates record immediately', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          userName: nonEmptyString(1, 100),
          firebaseUid: fc.uuid(),
        }),
        fc.record({
          eventId: objectIdString(),
          eventTitle: nonEmptyString(1, 100),
          eventDescription: nonEmptyString(1, 500),
          eventDate: fc.date({ min: new Date() }),
          location: nonEmptyString(1, 100),
          isPaid: fc.constant(false), // Free event
          eventFee: fc.constant(0),
          clubId: objectIdString(),
        }),
        fc.record({
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          status: fc.constant('approved'),
        }),
        async (userData, eventData, clubData) => {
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

          // Mock Event.findById with populate method
          Event.findById.mockReturnValue({
            populate: vi.fn().mockResolvedValue({
              _id: new mongoose.Types.ObjectId(eventData.eventId),
              title: eventData.eventTitle,
              description: eventData.eventDescription,
              eventDate: eventData.eventDate,
              location: eventData.location,
              isPaid: eventData.isPaid,
              eventFee: eventData.eventFee,
              clubId: new mongoose.Types.ObjectId(clubData.clubId),
              maxAttendees: undefined, // No limit
            })
          });

          // Mock Club.findById
          Club.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(clubData.clubId),
            clubName: clubData.clubName,
            status: clubData.status,
          });

          // Mock EventRegistration.findOne (no existing registration)
          EventRegistration.findOne.mockResolvedValue(null);

          // Mock EventRegistration.countDocuments
          EventRegistration.countDocuments.mockResolvedValue(0);

          // Mock EventRegistration.create
          const mockRegistrationId = fc.sample(objectIdString(), 1)[0];
          const mockRegistration = {
            _id: new mongoose.Types.ObjectId(mockRegistrationId),
            eventId: new mongoose.Types.ObjectId(eventData.eventId),
            userEmail: userData.userEmail,
            userId: new mongoose.Types.ObjectId(userData.userId),
            clubId: new mongoose.Types.ObjectId(clubData.clubId),
            status: 'registered', // Should be registered immediately for free events
            paymentId: undefined,
            registeredAt: new Date(),
            populate: vi.fn().mockImplementation(function() {
              this.userId = {
                _id: new mongoose.Types.ObjectId(userData.userId),
                name: userData.userName,
                email: userData.userEmail,
              };
              this.eventId = {
                _id: new mongoose.Types.ObjectId(eventData.eventId),
                title: eventData.eventTitle,
                eventDate: eventData.eventDate,
              };
              this.clubId = {
                _id: new mongoose.Types.ObjectId(clubData.clubId),
                clubName: clubData.clubName,
              };
              return Promise.resolve(this);
            }),
          };
          EventRegistration.create.mockResolvedValue(mockRegistration);

          // Make request to create registration without payment
          const response = await request(app)
            .post('/api/event-registrations')
            .set('Authorization', `Bearer ${memberToken}`)
            .send({
              eventId: eventData.eventId,
              // No paymentIntentId for free event
            });

          // Verify response
          expect(response.status).toBe(201);
          expect(response.body.registration).toBeDefined();

          // Verify that registration was created with status 'registered' immediately
          expect(response.body.registration.status).toBe('registered');

          // Verify that no payment ID is stored
          expect(response.body.registration.paymentId).toBeUndefined();

          // Verify EventRegistration.create was called with correct data
          expect(EventRegistration.create).toHaveBeenCalledWith(
            expect.objectContaining({
              eventId: eventData.eventId,
              userEmail: userData.userEmail,
              userId: expect.any(mongoose.Types.ObjectId),
              clubId: expect.any(mongoose.Types.ObjectId),
              status: 'registered',
              paymentId: undefined,
            })
          );

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 26: Full event blocks registration
  it('Property 26: Full event blocks registration', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          userName: nonEmptyString(1, 100),
          firebaseUid: fc.uuid(),
        }),
        fc.record({
          eventId: objectIdString(),
          eventTitle: nonEmptyString(1, 100),
          maxAttendees: fc.integer({ min: 1, max: 100 }),
          isPaid: fc.boolean(),
          eventFee: fc.nat(10000),
          clubId: objectIdString(),
        }),
        fc.record({
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          status: fc.constant('approved'),
        }),
        async (userData, eventData, clubData) => {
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

          // Mock Event.findById with populate method
          Event.findById.mockReturnValue({
            populate: vi.fn().mockResolvedValue({
              _id: new mongoose.Types.ObjectId(eventData.eventId),
              title: eventData.eventTitle,
              isPaid: eventData.isPaid,
              eventFee: eventData.eventFee,
              clubId: new mongoose.Types.ObjectId(clubData.clubId),
              maxAttendees: eventData.maxAttendees,
            })
          });

          // Mock Club.findById
          Club.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(clubData.clubId),
            clubName: clubData.clubName,
            status: clubData.status,
          });

          // Mock EventRegistration.findOne (no existing registration)
          EventRegistration.findOne.mockResolvedValue(null);

          // Mock EventRegistration.countDocuments - event is full
          EventRegistration.countDocuments.mockResolvedValue(eventData.maxAttendees);

          // Make request to register for full event
          const response = await request(app)
            .post('/api/event-registrations')
            .set('Authorization', `Bearer ${memberToken}`)
            .send({
              eventId: eventData.eventId,
            });

          // Verify response - should be 400 Bad Request
          expect(response.status).toBe(400);
          expect(response.body.error).toBeDefined();
          expect(response.body.error.toLowerCase()).toContain('full');

          // Verify EventRegistration.create was NOT called
          expect(EventRegistration.create).not.toHaveBeenCalled();

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 29: My Events displays user's registrations
  it('Property 29: My Events displays user\'s registrations', async () => {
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
            registrationId: objectIdString(),
            eventId: objectIdString(),
            eventTitle: nonEmptyString(1, 100),
            eventDescription: nonEmptyString(1, 500),
            eventDate: fc.date({ min: new Date() }),
            location: nonEmptyString(1, 100),
            isPaid: fc.boolean(),
            eventFee: fc.nat(10000),
            clubId: objectIdString(),
            clubName: nonEmptyString(1, 100),
            clubCategory: nonEmptyString(1, 50),
            clubLocation: nonEmptyString(1, 100),
            clubBannerImage: fc.webUrl(),
            status: fc.constantFrom('registered', 'cancelled'),
            registeredAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        async (userData, allRegistrations) => {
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

          // Filter to only registered events (not cancelled)
          const registeredEvents = allRegistrations.filter(r => r.status === 'registered');

          // Mock EventRegistration.find to return only registered events
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(registeredEvents.map(registration => ({
              _id: new mongoose.Types.ObjectId(registration.registrationId),
              eventId: {
                _id: new mongoose.Types.ObjectId(registration.eventId),
                title: registration.eventTitle,
                description: registration.eventDescription,
                eventDate: registration.eventDate,
                location: registration.location,
                isPaid: registration.isPaid,
                eventFee: registration.eventFee,
              },
              clubId: {
                _id: new mongoose.Types.ObjectId(registration.clubId),
                clubName: registration.clubName,
                category: registration.clubCategory,
                location: registration.clubLocation,
                bannerImage: registration.clubBannerImage,
              },
              userId: new mongoose.Types.ObjectId(userData.userId),
              userEmail: userData.userEmail,
              status: registration.status,
              registeredAt: registration.registeredAt,
            }))),
          };
          EventRegistration.find.mockReturnValue(mockQuery);

          // Make request to get my events
          const response = await request(app)
            .get('/api/event-registrations/my-events')
            .set('Authorization', `Bearer ${memberToken}`);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.events).toBeDefined();
          expect(Array.isArray(response.body.events)).toBe(true);

          // Verify that EventRegistration.find was called with correct query
          expect(EventRegistration.find).toHaveBeenCalledWith(
            expect.objectContaining({
              userId: expect.any(mongoose.Types.ObjectId),
              status: 'registered',
            })
          );

          // All returned events should be from registered registrations
          expect(response.body.events.length).toBe(registeredEvents.length);
          response.body.events.forEach(event => {
            expect(event.status).toBe('registered');
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 47: Event registrations display shows manager's events only
  it('Property 47: Event registrations display shows manager\'s events only', async () => {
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
            eventId: objectIdString(),
            eventTitle: nonEmptyString(1, 100),
            clubId: objectIdString(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        fc.array(
          fc.record({
            registrationId: objectIdString(),
            userId: objectIdString(),
            userName: nonEmptyString(1, 100),
            userEmail: fc.emailAddress(),
            eventId: objectIdString(),
            clubId: objectIdString(),
            status: fc.constantFrom('registered', 'cancelled'),
            registeredAt: fc.date(),
          }),
          { minLength: 0, maxLength: 30 }
        ),
        async (managerData, allClubs, allEvents, allRegistrations) => {
          // Assign some clubs to the manager
          const managerClubs = allClubs.slice(0, Math.ceil(allClubs.length / 2)).map(club => ({
            ...club,
            managerEmail: managerData.managerEmail,
          }));
          const managerClubIds = managerClubs.map(c => c.clubId);

          // Filter events to only those for manager's clubs
          const managerEvents = allEvents.filter(e => managerClubIds.includes(e.clubId));
          const managerEventIds = managerEvents.map(e => e.eventId);

          // Filter registrations to only those for manager's events
          const managerEventRegistrations = allRegistrations.filter(r =>
            managerEventIds.includes(r.eventId)
          );

          // Generate club manager token
          const managerToken = generateToken({
            userId: managerData.managerId,
            email: managerData.managerEmail,
            role: 'clubManager',
            firebaseUid: managerData.firebaseUid,
          });

          // Mock EventRegistration.find to return only registrations for manager's events
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(managerEventRegistrations.map(registration => ({
              _id: new mongoose.Types.ObjectId(registration.registrationId),
              userId: {
                _id: new mongoose.Types.ObjectId(registration.userId),
                name: registration.userName,
                email: registration.userEmail,
              },
              userEmail: registration.userEmail,
              eventId: {
                _id: new mongoose.Types.ObjectId(registration.eventId),
                title: managerEvents.find(e => e.eventId === registration.eventId)?.eventTitle || 'Test Event',
              },
              clubId: {
                _id: new mongoose.Types.ObjectId(registration.clubId),
                clubName: managerClubs.find(c => c.clubId === registration.clubId)?.clubName || 'Test Club',
              },
              status: registration.status,
              registeredAt: registration.registeredAt,
            }))),
          };
          EventRegistration.find.mockReturnValue(mockQuery);

          // Make request to get all registrations (filtered by clubId in query)
          const response = await request(app)
            .get('/api/event-registrations')
            .set('Authorization', `Bearer ${managerToken}`)
            .query({ clubId: managerClubIds[0] || 'test' });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.registrations).toBeDefined();
          expect(Array.isArray(response.body.registrations)).toBe(true);

          // All returned registrations should be for events from the specified club
          response.body.registrations.forEach(registration => {
            expect(managerClubIds).toContain(registration.clubId.toString());
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 48: Event registrations display includes all required fields
  it('Property 48: Event registrations display includes all required fields', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          firebaseUid: fc.uuid(),
        }),
        fc.array(
          fc.record({
            registrationId: objectIdString(),
            userId: objectIdString(),
            userName: nonEmptyString(1, 100),
            userEmail: fc.emailAddress(),
            photoURL: fc.option(fc.webUrl(), { nil: '' }),
            eventId: objectIdString(),
            eventTitle: nonEmptyString(1, 100),
            isPaid: fc.boolean(),
            eventFee: fc.nat(10000),
            clubId: objectIdString(),
            clubName: nonEmptyString(1, 100),
            status: fc.constantFrom('registered', 'cancelled'),
            registeredAt: fc.date(),
            paymentId: fc.option(fc.string({ minLength: 20, maxLength: 50 }), { nil: undefined }),
          }),
          { minLength: 1, maxLength: 20 }
        ),
        async (userData, registrations) => {
          // Generate token
          const token = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock EventRegistration.find
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(registrations.map(registration => ({
              _id: new mongoose.Types.ObjectId(registration.registrationId),
              userId: {
                _id: new mongoose.Types.ObjectId(registration.userId),
                name: registration.userName,
                email: registration.userEmail,
                photoURL: registration.photoURL,
              },
              userEmail: registration.userEmail,
              eventId: {
                _id: new mongoose.Types.ObjectId(registration.eventId),
                title: registration.eventTitle,
                isPaid: registration.isPaid,
                eventFee: registration.eventFee,
              },
              clubId: {
                _id: new mongoose.Types.ObjectId(registration.clubId),
                clubName: registration.clubName,
              },
              status: registration.status,
              registeredAt: registration.registeredAt,
              paymentId: registration.paymentId,
            }))),
          };
          EventRegistration.find.mockReturnValue(mockQuery);

          // Make request to get registrations
          const response = await request(app)
            .get('/api/event-registrations')
            .set('Authorization', `Bearer ${token}`);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.registrations).toBeDefined();
          expect(Array.isArray(response.body.registrations)).toBe(true);

          // Verify that each registration has all required fields
          response.body.registrations.forEach((registration, index) => {
            expect(registration).toHaveProperty('userEmail');
            expect(registration).toHaveProperty('status');
            expect(registration).toHaveProperty('registeredAt');
            
            // For paid events with payment, payment status should be included
            if (registrations[index].isPaid && registrations[index].paymentId !== undefined) {
              expect(registration).toHaveProperty('paymentId');
              expect(registration.paymentId).toBe(registrations[index].paymentId);
            }

            // Verify the data matches
            expect(registration.userEmail).toBe(registrations[index].userEmail);
            expect(registration.status).toBe(registrations[index].status);
            expect(new Date(registration.registeredAt)).toBeInstanceOf(Date);
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 49: Event registrations display shows capacity information
  it('Property 49: Event registrations display shows capacity information', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          firebaseUid: fc.uuid(),
        }),
        fc.array(
          fc.record({
            registrationId: objectIdString(),
            userId: objectIdString(),
            userName: nonEmptyString(1, 100),
            userEmail: fc.emailAddress(),
            eventId: objectIdString(),
            eventTitle: nonEmptyString(1, 100),
            maxAttendees: fc.option(fc.integer({ min: 1, max: 100 }), { nil: undefined }),
            clubId: objectIdString(),
            clubName: nonEmptyString(1, 100),
            status: fc.constantFrom('registered', 'cancelled'),
            registeredAt: fc.date(),
          }),
          { minLength: 1, maxLength: 20 }
        ),
        async (userData, registrations) => {
          // Generate token
          const token = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock EventRegistration.find
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(registrations.map(registration => ({
              _id: new mongoose.Types.ObjectId(registration.registrationId),
              userId: {
                _id: new mongoose.Types.ObjectId(registration.userId),
                name: registration.userName,
                email: registration.userEmail,
              },
              userEmail: registration.userEmail,
              eventId: {
                _id: new mongoose.Types.ObjectId(registration.eventId),
                title: registration.eventTitle,
                maxAttendees: registration.maxAttendees,
              },
              clubId: {
                _id: new mongoose.Types.ObjectId(registration.clubId),
                clubName: registration.clubName,
              },
              status: registration.status,
              registeredAt: registration.registeredAt,
            }))),
          };
          EventRegistration.find.mockReturnValue(mockQuery);

          // Make request to get registrations
          const response = await request(app)
            .get('/api/event-registrations')
            .set('Authorization', `Bearer ${token}`);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.registrations).toBeDefined();
          expect(Array.isArray(response.body.registrations)).toBe(true);

          // Verify that each registration includes maxAttendees information when defined
          response.body.registrations.forEach((registration, index) => {
            if (registrations[index].maxAttendees !== undefined) {
              expect(registration).toHaveProperty('maxAttendees');
              expect(registration.maxAttendees).toBe(registrations[index].maxAttendees);
            }
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 50: Registration status filter works correctly
  it('Property 50: Registration status filter works correctly', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          firebaseUid: fc.uuid(),
        }),
        fc.array(
          fc.record({
            registrationId: objectIdString(),
            userId: objectIdString(),
            userName: nonEmptyString(1, 100),
            userEmail: fc.emailAddress(),
            eventId: objectIdString(),
            eventTitle: nonEmptyString(1, 100),
            clubId: objectIdString(),
            clubName: nonEmptyString(1, 100),
            status: fc.constantFrom('registered', 'cancelled'),
            registeredAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        fc.constantFrom('registered', 'cancelled'),
        async (userData, allRegistrations, selectedStatus) => {
          // Generate token
          const token = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Filter registrations by selected status
          const filteredRegistrations = allRegistrations.filter(r => r.status === selectedStatus);

          // Mock EventRegistration.find
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(filteredRegistrations.map(registration => ({
              _id: new mongoose.Types.ObjectId(registration.registrationId),
              userId: {
                _id: new mongoose.Types.ObjectId(registration.userId),
                name: registration.userName,
                email: registration.userEmail,
              },
              userEmail: registration.userEmail,
              eventId: {
                _id: new mongoose.Types.ObjectId(registration.eventId),
                title: registration.eventTitle,
              },
              clubId: {
                _id: new mongoose.Types.ObjectId(registration.clubId),
                clubName: registration.clubName,
              },
              status: registration.status,
              registeredAt: registration.registeredAt,
            }))),
          };
          EventRegistration.find.mockReturnValue(mockQuery);

          // Make request with status filter
          const response = await request(app)
            .get('/api/event-registrations')
            .set('Authorization', `Bearer ${token}`)
            .query({ status: selectedStatus });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.registrations).toBeDefined();
          expect(Array.isArray(response.body.registrations)).toBe(true);

          // Verify that EventRegistration.find was called with status query
          expect(EventRegistration.find).toHaveBeenCalledWith(
            expect.objectContaining({
              status: selectedStatus,
            })
          );

          // All returned registrations should have the selected status
          response.body.registrations.forEach(registration => {
            expect(registration.status).toBe(selectedStatus);
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);
});
