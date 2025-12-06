import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fc from 'fast-check';
import request from 'supertest';
import express from 'express';
import mongoose from 'mongoose';

// Mock Event model
vi.mock('../models/Event.js', () => {
  return {
    default: {
      find: vi.fn(),
      findById: vi.fn(),
      create: vi.fn(),
      findByIdAndDelete: vi.fn(),
    },
  };
});

// Mock EventRegistration model
vi.mock('../models/EventRegistration.js', () => {
  return {
    default: {
      find: vi.fn(),
      deleteMany: vi.fn(),
    },
  };
});

// Mock Club model
vi.mock('../models/Club.js', () => {
  return {
    default: {
      find: vi.fn(),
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
  getAllEvents,
  getEventById,
  createEvent,
  updateEvent,
  deleteEvent,
} from '../controllers/eventController.js';
import { generateToken } from '../utils/jwt.js';
import authMiddleware from '../middleware/authMiddleware.js';
import roleMiddleware from '../middleware/roleMiddleware.js';
import Event from '../models/Event.js';
import EventRegistration from '../models/EventRegistration.js';
import Club from '../models/Club.js';
import User from '../models/User.js';

describe('Event Operations Property-Based Tests', () => {
  let app;

  beforeEach(() => {
    // Set up JWT secret for tests
    process.env.JWT_SECRET = 'test_secret_key_for_property_testing';

    // Create Express app
    app = express();
    app.use(express.json());
    
    // Add event routes
    app.get('/api/events', getAllEvents);
    
    app.get('/api/events/:id', (req, res, next) => {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        return authMiddleware(req, res, next);
      }
      next();
    }, getEventById);
    
    app.post('/api/events', authMiddleware, roleMiddleware(['clubManager', 'admin']), createEvent);
    app.patch('/api/events/:id', authMiddleware, updateEvent);
    app.delete('/api/events/:id', authMiddleware, deleteEvent);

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

  // Feature: clubsphere-membership-management, Property 18: Events listing displays events from approved clubs only
  it('Property 18: Events listing displays events from approved clubs only', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            clubId: objectIdString(),
            clubName: nonEmptyString(1, 100),
            clubStatus: fc.constantFrom('pending', 'approved', 'rejected'),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        fc.array(
          fc.record({
            _id: objectIdString(),
            clubId: objectIdString(),
            title: nonEmptyString(1, 100),
            description: nonEmptyString(1, 500),
            eventDate: fc.date({ min: new Date('2024-01-01'), max: new Date('2026-12-31') }),
            location: nonEmptyString(1, 100),
            isPaid: fc.boolean(),
            eventFee: fc.nat(10000),
            maxAttendees: fc.option(fc.integer({ min: 1, max: 1000 }), { nil: undefined }),
            createdAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        async (allClubs, allEvents) => {
          // Filter to only approved clubs
          const approvedClubs = allClubs.filter(club => club.clubStatus === 'approved');
          const approvedClubIds = approvedClubs.map(c => c.clubId);
          
          // Mock Club.find to return approved clubs
          Club.find.mockResolvedValue(approvedClubs.map(club => ({
            _id: new mongoose.Types.ObjectId(club.clubId),
            clubName: club.clubName,
            status: club.clubStatus,
          })));
          
          // Filter events to only those from approved clubs
          const eventsFromApprovedClubs = allEvents.filter(event =>
            approvedClubIds.includes(event.clubId)
          );
          
          // Mock Club.find to return approved clubs with select method
          const mockClubQuery = {
            select: vi.fn().mockResolvedValue(approvedClubs.map(club => ({
              _id: new mongoose.Types.ObjectId(club.clubId),
            }))),
          };
          Club.find.mockReturnValue(mockClubQuery);
          
          // Mock Event.find to return events from approved clubs
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(eventsFromApprovedClubs.map(event => {
              const club = approvedClubs.find(c => c.clubId === event.clubId);
              return {
                _id: new mongoose.Types.ObjectId(event._id),
                clubId: {
                  _id: new mongoose.Types.ObjectId(event.clubId),
                  clubName: club?.clubName || 'Test Club',
                  category: 'Test Category',
                  location: 'Test Location',
                },
                title: event.title,
                description: event.description,
                eventDate: event.eventDate,
                location: event.location,
                isPaid: event.isPaid,
                eventFee: event.eventFee,
                maxAttendees: event.maxAttendees,
                registrationCount: 0,
                createdAt: event.createdAt,
              };
            })),
          };
          Event.find.mockReturnValue(mockQuery);

          // Make request without authentication (non-admin user)
          const response = await request(app)
            .get('/api/events');

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.events).toBeDefined();
          expect(Array.isArray(response.body.events)).toBe(true);

          // Verify that Club.find was called to get approved clubs
          expect(Club.find).toHaveBeenCalledWith({ status: 'approved' });

          // Verify that Event.find was called with approved club IDs
          expect(Event.find).toHaveBeenCalledWith(
            expect.objectContaining({
              clubId: expect.objectContaining({ $in: expect.any(Array) })
            })
          );

          // All returned events should be from approved clubs
          response.body.events.forEach(event => {
            expect(approvedClubIds).toContain(event.clubId.toString());
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 19: Event search returns matching results
  it('Property 19: Event search returns matching results', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            clubId: objectIdString(),
            clubName: nonEmptyString(1, 100),
          }),
          { minLength: 1, maxLength: 10 }
        ),
        fc.array(
          fc.record({
            _id: objectIdString(),
            clubId: objectIdString(),
            title: nonEmptyString(1, 100),
            description: nonEmptyString(1, 500),
            eventDate: fc.date({ min: new Date('2024-01-01'), max: new Date('2026-12-31') }),
            location: nonEmptyString(1, 100),
            isPaid: fc.boolean(),
            eventFee: fc.nat(10000),
            maxAttendees: fc.option(fc.integer({ min: 1, max: 1000 }), { nil: undefined }),
            createdAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        nonEmptyString(1, 50),
        async (approvedClubs, allEvents, searchTerm) => {
          // Mock Club.find to return approved clubs with select method
          const mockClubQuery = {
            select: vi.fn().mockResolvedValue(approvedClubs.map(club => ({
              _id: new mongoose.Types.ObjectId(club.clubId),
            }))),
          };
          Club.find.mockReturnValue(mockClubQuery);
          
          const approvedClubIds = approvedClubs.map(c => c.clubId);
          
          // Filter events that match the search term (case-insensitive)
          const matchingEvents = allEvents.filter(event =>
            approvedClubIds.includes(event.clubId) &&
            event.title.toLowerCase().includes(searchTerm.toLowerCase())
          );
          
          // Mock Event.find to return matching events
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(matchingEvents.map(event => {
              const club = approvedClubs.find(c => c.clubId === event.clubId);
              return {
                _id: new mongoose.Types.ObjectId(event._id),
                clubId: {
                  _id: new mongoose.Types.ObjectId(event.clubId),
                  clubName: club?.clubName || 'Test Club',
                  category: 'Test Category',
                  location: 'Test Location',
                },
                title: event.title,
                description: event.description,
                eventDate: event.eventDate,
                location: event.location,
                isPaid: event.isPaid,
                eventFee: event.eventFee,
                maxAttendees: event.maxAttendees,
                registrationCount: 0,
                createdAt: event.createdAt,
              };
            })),
          };
          Event.find.mockReturnValue(mockQuery);

          // Make request with search query
          const response = await request(app)
            .get('/api/events')
            .query({ search: searchTerm });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.events).toBeDefined();
          expect(Array.isArray(response.body.events)).toBe(true);

          // Verify that Event.find was called with text search query
          expect(Event.find).toHaveBeenCalledWith(
            expect.objectContaining({
              $text: { $search: searchTerm },
              clubId: expect.objectContaining({ $in: expect.any(Array) })
            })
          );

          // All returned events should match the search term
          response.body.events.forEach(event => {
            expect(event.title.toLowerCase()).toContain(searchTerm.toLowerCase());
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 20: Event filter by club returns correct results
  it('Property 20: Event filter by club returns correct results', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
        }),
        fc.array(
          fc.record({
            _id: objectIdString(),
            clubId: objectIdString(),
            title: nonEmptyString(1, 100),
            description: nonEmptyString(1, 500),
            eventDate: fc.date({ min: new Date('2024-01-01'), max: new Date('2026-12-31') }),
            location: nonEmptyString(1, 100),
            isPaid: fc.boolean(),
            eventFee: fc.nat(10000),
            maxAttendees: fc.option(fc.integer({ min: 1, max: 1000 }), { nil: undefined }),
            createdAt: fc.date(),
          }),
          { minLength: 0, maxLength: 20 }
        ),
        async (selectedClub, allEvents) => {
          // Mock Club.find to return approved clubs (including selected club) with select method
          const mockClubQuery = {
            select: vi.fn().mockResolvedValue([{
              _id: new mongoose.Types.ObjectId(selectedClub.clubId),
            }]),
          };
          Club.find.mockReturnValue(mockClubQuery);
          
          // Mock Club.findById for the selected club
          Club.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(selectedClub.clubId),
            clubName: selectedClub.clubName,
            status: 'approved',
          });
          
          // Filter events to only those from the selected club
          const eventsFromSelectedClub = allEvents.filter(event =>
            event.clubId === selectedClub.clubId
          );
          
          // Mock Event.find to return events from selected club
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(eventsFromSelectedClub.map(event => ({
              _id: new mongoose.Types.ObjectId(event._id),
              clubId: {
                _id: new mongoose.Types.ObjectId(event.clubId),
                clubName: selectedClub.clubName,
                category: 'Test Category',
                location: 'Test Location',
              },
              title: event.title,
              description: event.description,
              eventDate: event.eventDate,
              location: event.location,
              isPaid: event.isPaid,
              eventFee: event.eventFee,
              maxAttendees: event.maxAttendees,
              registrationCount: 0,
              createdAt: event.createdAt,
            }))),
          };
          Event.find.mockReturnValue(mockQuery);

          // Make request with club filter
          const response = await request(app)
            .get('/api/events')
            .query({ clubId: selectedClub.clubId });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.events).toBeDefined();
          expect(Array.isArray(response.body.events)).toBe(true);

          // Verify that Club.findById was called to check if club is approved
          expect(Club.findById).toHaveBeenCalledWith(selectedClub.clubId);

          // Verify that Event.find was called with clubId query
          expect(Event.find).toHaveBeenCalledWith(
            expect.objectContaining({
              clubId: selectedClub.clubId
            })
          );

          // All returned events should be from the selected club
          response.body.events.forEach(event => {
            expect(event.clubId.toString()).toBe(selectedClub.clubId);
          });

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 21: Event sorting orders results correctly
  it('Property 21: Event sorting orders results correctly', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            clubId: objectIdString(),
            clubName: nonEmptyString(1, 100),
          }),
          { minLength: 1, maxLength: 10 }
        ),
        fc.array(
          fc.record({
            _id: objectIdString(),
            clubId: objectIdString(),
            title: nonEmptyString(1, 100),
            description: nonEmptyString(1, 500),
            eventDate: fc.date({ min: new Date('2024-01-01'), max: new Date('2026-12-31') })
              .filter(d => !isNaN(d.getTime())),
            location: nonEmptyString(1, 100),
            isPaid: fc.boolean(),
            eventFee: fc.nat(10000),
            maxAttendees: fc.option(fc.integer({ min: 1, max: 1000 }), { nil: undefined }),
            createdAt: fc.date({ min: new Date('2020-01-01'), max: new Date('2025-12-31') })
              .filter(d => !isNaN(d.getTime())),
          }),
          { minLength: 2, maxLength: 20 }
        ),
        fc.constantFrom('dateAsc', 'dateDesc', 'newest', 'oldest'),
        async (approvedClubs, allEvents, sortOption) => {
          // Mock Club.find to return approved clubs with select method
          const mockClubQuery = {
            select: vi.fn().mockResolvedValue(approvedClubs.map(club => ({
              _id: new mongoose.Types.ObjectId(club.clubId),
            }))),
          };
          Club.find.mockReturnValue(mockClubQuery);
          
          const approvedClubIds = approvedClubs.map(c => c.clubId);
          
          // Filter events to only those from approved clubs
          const eventsFromApprovedClubs = allEvents.filter(event =>
            approvedClubIds.includes(event.clubId)
          );
          
          // Sort events according to the sort option
          let sortedEvents = [...eventsFromApprovedClubs];
          switch (sortOption) {
            case 'dateAsc':
              sortedEvents.sort((a, b) => a.eventDate.getTime() - b.eventDate.getTime());
              break;
            case 'dateDesc':
              sortedEvents.sort((a, b) => b.eventDate.getTime() - a.eventDate.getTime());
              break;
            case 'newest':
              sortedEvents.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
              break;
            case 'oldest':
              sortedEvents.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
              break;
          }
          
          // Mock Event.find to return sorted events
          const mockQuery = {
            populate: vi.fn().mockReturnThis(),
            sort: vi.fn().mockReturnThis(),
            select: vi.fn().mockResolvedValue(sortedEvents.map(event => {
              const club = approvedClubs.find(c => c.clubId === event.clubId);
              return {
                _id: new mongoose.Types.ObjectId(event._id),
                clubId: {
                  _id: new mongoose.Types.ObjectId(event.clubId),
                  clubName: club?.clubName || 'Test Club',
                  category: 'Test Category',
                  location: 'Test Location',
                },
                title: event.title,
                description: event.description,
                eventDate: event.eventDate,
                location: event.location,
                isPaid: event.isPaid,
                eventFee: event.eventFee,
                maxAttendees: event.maxAttendees,
                registrationCount: 0,
                createdAt: event.createdAt,
              };
            })),
          };
          Event.find.mockReturnValue(mockQuery);

          // Make request with sort option
          const response = await request(app)
            .get('/api/events')
            .query({ sort: sortOption });

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.events).toBeDefined();
          expect(Array.isArray(response.body.events)).toBe(true);

          // Verify that the events are sorted correctly
          if (response.body.events.length >= 2) {
            for (let i = 0; i < response.body.events.length - 1; i++) {
              const current = response.body.events[i];
              const next = response.body.events[i + 1];

              switch (sortOption) {
                case 'dateAsc':
                  expect(new Date(current.eventDate).getTime()).toBeLessThanOrEqual(
                    new Date(next.eventDate).getTime()
                  );
                  break;
                case 'dateDesc':
                  expect(new Date(current.eventDate).getTime()).toBeGreaterThanOrEqual(
                    new Date(next.eventDate).getTime()
                  );
                  break;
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
              }
            }
          }

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 40: Event creation links to correct club
  it('Property 40: Event creation links to correct club', async () => {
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
          managerEmail: fc.emailAddress(),
        }),
        fc.record({
          title: nonEmptyString(1, 100),
          description: nonEmptyString(1, 500),
          eventDate: fc.date({ min: new Date('2024-01-01'), max: new Date('2026-12-31') }),
          location: nonEmptyString(1, 100),
          isPaid: fc.boolean(),
          eventFee: fc.nat(10000),
          maxAttendees: fc.option(fc.integer({ min: 1, max: 1000 }), { nil: undefined }),
        }).filter(data => !data.isPaid || data.eventFee > 0), // Ensure paid events have fee > 0
        async (userData, clubData, eventData) => {
          // Ensure manager email matches user email
          clubData.managerEmail = userData.userEmail;
          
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

          // Mock Club.findById to return the club
          Club.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(clubData.clubId),
            clubName: clubData.clubName,
            managerEmail: clubData.managerEmail,
            status: 'approved',
          });

          // Mock Event.create
          const mockEventId = fc.sample(objectIdString(), 1)[0];
          const mockCreatedEvent = {
            _id: new mongoose.Types.ObjectId(mockEventId),
            clubId: new mongoose.Types.ObjectId(clubData.clubId),
            title: eventData.title,
            description: eventData.description,
            eventDate: eventData.eventDate,
            location: eventData.location,
            isPaid: eventData.isPaid || false,
            eventFee: eventData.eventFee || 0,
            maxAttendees: eventData.maxAttendees,
            createdAt: new Date(),
          };
          Event.create.mockResolvedValue(mockCreatedEvent);

          // Make request to create event
          const response = await request(app)
            .post('/api/events')
            .set('Authorization', `Bearer ${managerToken}`)
            .send({
              clubId: clubData.clubId,
              title: eventData.title,
              description: eventData.description,
              eventDate: eventData.eventDate,
              location: eventData.location,
              isPaid: eventData.isPaid,
              eventFee: eventData.eventFee,
              maxAttendees: eventData.maxAttendees,
            });

          // Verify response
          expect(response.status).toBe(201);
          expect(response.body.event).toBeDefined();

          // Verify that the event is linked to the correct club
          expect(response.body.event.clubId.toString()).toBe(clubData.clubId);

          // Verify Event.create was called with correct clubId
          expect(Event.create).toHaveBeenCalledWith(
            expect.objectContaining({
              clubId: clubData.clubId,
              title: eventData.title,
              description: eventData.description,
            })
          );

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 41: Event creation validates club ownership
  it('Property 41: Event creation validates club ownership', async () => {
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
        }),
        fc.record({
          title: nonEmptyString(1, 100),
          description: nonEmptyString(1, 500),
          eventDate: fc.date({ min: new Date('2024-01-01'), max: new Date('2026-12-31') }),
          location: nonEmptyString(1, 100),
          isPaid: fc.boolean(),
          eventFee: fc.nat(10000),
        }),
        async (ownerData, unauthorizedUserData, clubData, eventData) => {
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

          // Mock User.findById
          User.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(unauthorizedUserData.unauthorizedUserId),
            email: unauthorizedUserData.unauthorizedUserEmail,
            role: 'clubManager',
            firebaseUid: unauthorizedUserData.unauthorizedUserFirebaseUid,
          });

          // Mock Club.findById - club owned by different user
          Club.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(clubData.clubId),
            clubName: clubData.clubName,
            managerEmail: ownerData.ownerEmail, // Owned by different user
            status: 'approved',
          });

          // Make request to create event with unauthorized user
          const response = await request(app)
            .post('/api/events')
            .set('Authorization', `Bearer ${unauthorizedToken}`)
            .send({
              clubId: clubData.clubId,
              title: eventData.title,
              description: eventData.description,
              eventDate: eventData.eventDate,
              location: eventData.location,
              isPaid: eventData.isPaid,
              eventFee: eventData.eventFee,
            });

          // Verify response - should be 403 Forbidden
          expect(response.status).toBe(403);
          expect(response.body.error).toBeDefined();
          expect(response.body.error.toLowerCase()).toContain('access denied');

          // Verify Event.create was NOT called
          expect(Event.create).not.toHaveBeenCalled();

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 43: Event creation sets timestamp
  it('Property 43: Event creation sets timestamp', async () => {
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
        }),
        fc.record({
          title: nonEmptyString(1, 100),
          description: nonEmptyString(1, 500),
          eventDate: fc.date({ min: new Date('2024-01-01'), max: new Date('2026-12-31') })
            .filter(d => !isNaN(d.getTime())),
          location: nonEmptyString(1, 100),
          isPaid: fc.boolean(),
          eventFee: fc.nat(10000),
        }).filter(data => !data.isPaid || data.eventFee > 0), // Ensure paid events have fee > 0
        async (userData, clubData, eventData) => {
          // Generate club manager token
          const managerToken = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock User.findById
          User.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(userData.userId),
            name: userData.userName,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock Club.findById - club owned by user
          Club.findById.mockResolvedValue({
            _id: new mongoose.Types.ObjectId(clubData.clubId),
            clubName: clubData.clubName,
            managerEmail: userData.userEmail,
            status: 'approved',
          });

          // Mock Event.create with timestamp
          const mockEventId = fc.sample(objectIdString(), 1)[0];
          const createdAt = new Date();
          const mockCreatedEvent = {
            _id: new mongoose.Types.ObjectId(mockEventId),
            clubId: new mongoose.Types.ObjectId(clubData.clubId),
            title: eventData.title,
            description: eventData.description,
            eventDate: eventData.eventDate,
            location: eventData.location,
            isPaid: eventData.isPaid || false,
            eventFee: eventData.eventFee || 0,
            createdAt: createdAt,
          };
          Event.create.mockResolvedValue(mockCreatedEvent);

          // Make request to create event
          const response = await request(app)
            .post('/api/events')
            .set('Authorization', `Bearer ${managerToken}`)
            .send({
              clubId: clubData.clubId,
              title: eventData.title,
              description: eventData.description,
              eventDate: eventData.eventDate,
              location: eventData.location,
              isPaid: eventData.isPaid,
              eventFee: eventData.eventFee,
            });

          // Verify response
          expect(response.status).toBe(201);
          expect(response.body.event).toBeDefined();

          // Verify that createdAt timestamp is set
          expect(response.body.event.createdAt).toBeDefined();
          expect(new Date(response.body.event.createdAt)).toBeInstanceOf(Date);
          expect(isNaN(new Date(response.body.event.createdAt).getTime())).toBe(false);

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 44: Event update modifies record
  it('Property 44: Event update modifies record', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          firebaseUid: fc.uuid(),
        }),
        fc.record({
          eventId: objectIdString(),
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          title: nonEmptyString(1, 100),
          description: nonEmptyString(1, 500),
          eventDate: fc.date({ min: new Date('2024-01-01'), max: new Date('2026-12-31') }),
          location: nonEmptyString(1, 100),
          isPaid: fc.boolean(),
          eventFee: fc.nat(10000),
        }),
        fc.record({
          newTitle: fc.option(nonEmptyString(1, 100), { nil: undefined }),
          newDescription: fc.option(nonEmptyString(1, 500), { nil: undefined }),
          newLocation: fc.option(nonEmptyString(1, 100), { nil: undefined }),
        }),
        async (userData, existingEvent, updates) => {
          // Generate club manager token
          const managerToken = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock existing event
          const originalUpdatedAt = new Date('2024-01-01');
          const mockEvent = {
            _id: new mongoose.Types.ObjectId(existingEvent.eventId),
            clubId: {
              _id: new mongoose.Types.ObjectId(existingEvent.clubId),
              clubName: existingEvent.clubName,
              managerEmail: userData.userEmail, // Owned by user
              status: 'approved',
            },
            title: existingEvent.title,
            description: existingEvent.description,
            eventDate: existingEvent.eventDate,
            location: existingEvent.location,
            isPaid: existingEvent.isPaid,
            eventFee: existingEvent.eventFee,
            createdAt: new Date('2024-01-01'),
            updatedAt: originalUpdatedAt,
            save: vi.fn().mockImplementation(function() {
              this.updatedAt = new Date();
              return Promise.resolve(this);
            }),
          };

          Event.findById.mockReturnValue({
            populate: vi.fn().mockResolvedValue(mockEvent),
          });

          // Make request to update event
          const updateData = {};
          if (updates.newTitle !== undefined) updateData.title = updates.newTitle;
          if (updates.newDescription !== undefined) updateData.description = updates.newDescription;
          if (updates.newLocation !== undefined) updateData.location = updates.newLocation;

          const response = await request(app)
            .patch(`/api/events/${existingEvent.eventId}`)
            .set('Authorization', `Bearer ${managerToken}`)
            .send(updateData);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.event).toBeDefined();

          // Verify that the event was updated
          if (updates.newTitle !== undefined) {
            expect(mockEvent.title).toBe(updates.newTitle);
          }
          if (updates.newDescription !== undefined) {
            expect(mockEvent.description).toBe(updates.newDescription);
          }
          if (updates.newLocation !== undefined) {
            expect(mockEvent.location).toBe(updates.newLocation);
          }

          // Verify that updatedAt timestamp was set
          expect(mockEvent.updatedAt).toBeDefined();
          expect(mockEvent.updatedAt.getTime()).toBeGreaterThan(originalUpdatedAt.getTime());

          // Verify save was called
          expect(mockEvent.save).toHaveBeenCalled();

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 45: Event deletion removes event and registrations
  it('Property 45: Event deletion removes event and registrations', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          userId: objectIdString(),
          userEmail: fc.emailAddress(),
          firebaseUid: fc.uuid(),
        }),
        fc.record({
          eventId: objectIdString(),
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          title: nonEmptyString(1, 100),
        }),
        fc.array(
          fc.record({
            registrationId: objectIdString(),
            userId: objectIdString(),
            userEmail: fc.emailAddress(),
          }),
          { minLength: 0, maxLength: 10 }
        ),
        async (userData, eventData, registrations) => {
          // Generate club manager token
          const managerToken = generateToken({
            userId: userData.userId,
            email: userData.userEmail,
            role: 'clubManager',
            firebaseUid: userData.firebaseUid,
          });

          // Mock existing event
          const mockEvent = {
            _id: new mongoose.Types.ObjectId(eventData.eventId),
            clubId: {
              _id: new mongoose.Types.ObjectId(eventData.clubId),
              clubName: eventData.clubName,
              managerEmail: userData.userEmail, // Owned by user
              status: 'approved',
            },
            title: eventData.title,
            description: 'Test Description',
            eventDate: new Date('2025-01-01'),
            location: 'Test Location',
            isPaid: false,
            eventFee: 0,
          };

          Event.findById.mockReturnValue({
            populate: vi.fn().mockResolvedValue(mockEvent),
          });
          Event.findByIdAndDelete.mockResolvedValue(mockEvent);

          // Mock EventRegistration.deleteMany
          EventRegistration.deleteMany.mockResolvedValue({
            deletedCount: registrations.length,
          });

          // Make request to delete event
          const response = await request(app)
            .delete(`/api/events/${eventData.eventId}`)
            .set('Authorization', `Bearer ${managerToken}`);

          // Verify response
          expect(response.status).toBe(200);
          expect(response.body.success).toBe(true);

          // Verify that EventRegistration.deleteMany was called with correct eventId
          expect(EventRegistration.deleteMany).toHaveBeenCalledWith({
            eventId: eventData.eventId,
          });

          // Verify that Event.findByIdAndDelete was called
          expect(Event.findByIdAndDelete).toHaveBeenCalledWith(eventData.eventId);

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);

  // Feature: clubsphere-membership-management, Property 46: Unauthorized event modification is blocked
  it('Property 46: Unauthorized event modification is blocked', async () => {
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
          eventId: objectIdString(),
          clubId: objectIdString(),
          clubName: nonEmptyString(1, 100),
          title: nonEmptyString(1, 100),
        }),
        async (ownerData, unauthorizedUserData, eventData) => {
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

          // Mock existing event owned by different user
          const mockEvent = {
            _id: new mongoose.Types.ObjectId(eventData.eventId),
            clubId: {
              _id: new mongoose.Types.ObjectId(eventData.clubId),
              clubName: eventData.clubName,
              managerEmail: ownerData.ownerEmail, // Owned by different user
              status: 'approved',
            },
            title: eventData.title,
            description: 'Test Description',
            eventDate: new Date('2025-01-01'),
            location: 'Test Location',
            isPaid: false,
            eventFee: 0,
            save: vi.fn(),
          };

          Event.findById.mockReturnValue({
            populate: vi.fn().mockResolvedValue(mockEvent),
          });

          // Make request to update event with unauthorized user
          const response = await request(app)
            .patch(`/api/events/${eventData.eventId}`)
            .set('Authorization', `Bearer ${unauthorizedToken}`)
            .send({ title: 'New Title' });

          // Verify response - should be 403 Forbidden
          expect(response.status).toBe(403);
          expect(response.body.error).toBeDefined();
          expect(response.body.error.toLowerCase()).toContain('access denied');

          // Verify that save was NOT called (event was not updated)
          expect(mockEvent.save).not.toHaveBeenCalled();

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 30000);
});
