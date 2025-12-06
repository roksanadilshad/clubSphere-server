import Event from '../models/Event.js';
import EventRegistration from '../models/EventRegistration.js';
import Club from '../models/Club.js';
import User from '../models/User.js';

/**
 * Get all events with search, filter, and sort
 * GET /api/events
 * Query params: search, clubId, sort
 */
export const getAllEvents = async (req, res) => {
  try {
    const { search, clubId, sort } = req.query;
    
    // Build query - only show events from approved clubs
    let query = {};
    
    // Get approved club IDs
    const approvedClubs = await Club.find({ status: 'approved' }).select('_id');
    const approvedClubIds = approvedClubs.map(club => club._id);
    
    query.clubId = { $in: approvedClubIds };
    
    // Search by event title (text search)
    if (search) {
      query.$text = { $search: search };
    }
    
    // Filter by club
    if (clubId) {
      // Ensure the club is approved
      const club = await Club.findById(clubId);
      if (club && club.status === 'approved') {
        query.clubId = clubId;
      } else {
        // If club doesn't exist or not approved, return empty results
        return res.json({ events: [] });
      }
    }
    
    // Build sort options
    let sortOptions = {};
    switch (sort) {
      case 'dateAsc':
        sortOptions = { eventDate: 1 };
        break;
      case 'dateDesc':
        sortOptions = { eventDate: -1 };
        break;
      case 'newest':
        sortOptions = { createdAt: -1 };
        break;
      case 'oldest':
        sortOptions = { createdAt: 1 };
        break;
      default:
        sortOptions = { eventDate: 1 }; // Default: upcoming events first
    }
    
    // Execute query with population
    const events = await Event.find(query)
      .populate('clubId', 'clubName category location')
      .populate('registrationCount')
      .sort(sortOptions)
      .select('-__v');
    
    res.json({
      events: events.map(event => ({
        id: event._id,
        clubId: event.clubId?._id,
        clubName: event.clubId?.clubName,
        clubCategory: event.clubId?.category,
        clubLocation: event.clubId?.location,
        title: event.title,
        description: event.description,
        eventDate: event.eventDate,
        location: event.location,
        isPaid: event.isPaid,
        eventFee: event.eventFee,
        maxAttendees: event.maxAttendees,
        registrationCount: event.registrationCount || 0,
        isFull: event.maxAttendees ? (event.registrationCount || 0) >= event.maxAttendees : false,
        createdAt: event.createdAt,
        updatedAt: event.updatedAt
      }))
    });
  } catch (error) {
    console.error('Get all events error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to fetch events' 
    });
  }
};

/**
 * Get event by ID
 * GET /api/events/:id
 */
export const getEventById = async (req, res) => {
  try {
    const { id } = req.params;
    
    const event = await Event.findById(id)
      .populate('clubId', 'clubName category location managerEmail status')
      .populate('registrationCount')
      .select('-__v');
    
    if (!event) {
      return res.status(404).json({ 
        error: 'Event not found' 
      });
    }
    
    // Check if the club is approved (unless user is admin or club manager)
    if (event.clubId.status !== 'approved') {
      const isAdmin = req.user && req.user.role === 'admin';
      const isManager = req.user && req.user.email === event.clubId.managerEmail;
      
      if (!isAdmin && !isManager) {
        return res.status(404).json({ 
          error: 'Event not found' 
        });
      }
    }
    
    res.json({
      event: {
        id: event._id,
        clubId: event.clubId._id,
        clubName: event.clubId.clubName,
        clubCategory: event.clubId.category,
        clubLocation: event.clubId.location,
        title: event.title,
        description: event.description,
        eventDate: event.eventDate,
        location: event.location,
        isPaid: event.isPaid,
        eventFee: event.eventFee,
        maxAttendees: event.maxAttendees,
        registrationCount: event.registrationCount || 0,
        isFull: event.maxAttendees ? (event.registrationCount || 0) >= event.maxAttendees : false,
        createdAt: event.createdAt,
        updatedAt: event.updatedAt
      }
    });
  } catch (error) {
    console.error('Get event by ID error:', error);
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Event not found' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to fetch event' 
    });
  }
};

/**
 * Create a new event (club manager only)
 * POST /api/events
 */
export const createEvent = async (req, res) => {
  try {
    const { clubId, title, description, eventDate, location, isPaid, eventFee, maxAttendees } = req.body;
    
    // Validate required fields
    if (!clubId || !title || !description || !eventDate || !location) {
      return res.status(400).json({ 
        error: 'All fields are required: clubId, title, description, eventDate, location' 
      });
    }
    
    // Find the club
    const club = await Club.findById(clubId);
    
    if (!club) {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    // Verify club ownership - must be the club manager
    if (club.managerEmail !== req.user.email && req.user.role !== 'admin') {
      return res.status(403).json({ 
        error: 'Access denied. You can only create events for clubs you manage.' 
      });
    }
    
    // Validate isPaid and eventFee
    if (isPaid && (!eventFee || eventFee <= 0)) {
      return res.status(400).json({ 
        error: 'Paid events must have an event fee greater than 0' 
      });
    }
    
    // Validate maxAttendees
    if (maxAttendees !== undefined && maxAttendees < 1) {
      return res.status(400).json({ 
        error: 'Maximum attendees must be at least 1' 
      });
    }
    
    // Create event
    const event = await Event.create({
      clubId,
      title,
      description,
      eventDate,
      location,
      isPaid: isPaid || false,
      eventFee: eventFee || 0,
      maxAttendees
    });
    
    res.status(201).json({
      event: {
        id: event._id,
        clubId: event.clubId,
        title: event.title,
        description: event.description,
        eventDate: event.eventDate,
        location: event.location,
        isPaid: event.isPaid,
        eventFee: event.eventFee,
        maxAttendees: event.maxAttendees,
        createdAt: event.createdAt
      },
      message: 'Event created successfully'
    });
  } catch (error) {
    console.error('Create event error:', error);
    
    // Handle validation errors
    if (error.code === 'INVALID_EVENT_FEE') {
      return res.status(400).json({ 
        error: error.message 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to create event' 
    });
  }
};

/**
 * Update event (owner only)
 * PATCH /api/events/:id
 */
export const updateEvent = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, eventDate, location, isPaid, eventFee, maxAttendees } = req.body;
    
    // Find event with club info
    const event = await Event.findById(id).populate('clubId');
    
    if (!event) {
      return res.status(404).json({ 
        error: 'Event not found' 
      });
    }
    
    // Check authorization: must be club manager (owner)
    const isOwner = event.clubId.managerEmail === req.user.email;
    const isAdmin = req.user.role === 'admin';
    
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ 
        error: 'Access denied. You can only edit events for clubs you manage.' 
      });
    }
    
    // Update fields if provided
    if (title !== undefined) event.title = title;
    if (description !== undefined) event.description = description;
    if (eventDate !== undefined) event.eventDate = eventDate;
    if (location !== undefined) event.location = location;
    if (isPaid !== undefined) event.isPaid = isPaid;
    if (eventFee !== undefined) {
      if (eventFee < 0) {
        return res.status(400).json({ 
          error: 'Event fee cannot be negative' 
        });
      }
      event.eventFee = eventFee;
    }
    if (maxAttendees !== undefined) {
      if (maxAttendees < 1) {
        return res.status(400).json({ 
          error: 'Maximum attendees must be at least 1' 
        });
      }
      event.maxAttendees = maxAttendees;
    }
    
    event.updatedAt = new Date();
    await event.save();
    
    res.json({
      event: {
        id: event._id,
        clubId: event.clubId._id,
        title: event.title,
        description: event.description,
        eventDate: event.eventDate,
        location: event.location,
        isPaid: event.isPaid,
        eventFee: event.eventFee,
        maxAttendees: event.maxAttendees,
        updatedAt: event.updatedAt
      },
      message: 'Event updated successfully'
    });
  } catch (error) {
    console.error('Update event error:', error);
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Event not found' 
      });
    }
    
    // Handle validation errors
    if (error.code === 'INVALID_EVENT_FEE') {
      return res.status(400).json({ 
        error: error.message 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to update event' 
    });
  }
};

/**
 * Delete event (owner only)
 * DELETE /api/events/:id
 */
export const deleteEvent = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Find event with club info
    const event = await Event.findById(id).populate('clubId');
    
    if (!event) {
      return res.status(404).json({ 
        error: 'Event not found' 
      });
    }
    
    // Check authorization: must be club manager (owner)
    const isOwner = event.clubId.managerEmail === req.user.email;
    const isAdmin = req.user.role === 'admin';
    
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ 
        error: 'Access denied. You can only delete events for clubs you manage.' 
      });
    }
    
    // Delete all event registrations first
    await EventRegistration.deleteMany({ eventId: id });
    
    // Delete the event
    await Event.findByIdAndDelete(id);
    
    res.json({
      success: true,
      message: 'Event and all associated registrations deleted successfully'
    });
  } catch (error) {
    console.error('Delete event error:', error);
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Event not found' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to delete event' 
    });
  }
};

/**
 * Get event registrations (owner or admin)
 * GET /api/events/:id/registrations
 */
export const getEventRegistrations = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Find event with club info
    const event = await Event.findById(id).populate('clubId');
    
    if (!event) {
      return res.status(404).json({ 
        error: 'Event not found' 
      });
    }
    
    // Check authorization: must be club manager (owner) or admin
    const isOwner = event.clubId.managerEmail === req.user.email;
    const isAdmin = req.user.role === 'admin';
    
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ 
        error: 'Access denied. You can only view registrations for events you manage.' 
      });
    }
    
    // Get all registrations for this event
    const registrations = await EventRegistration.find({ eventId: id })
      .populate('userId', 'name email photoURL')
      .sort({ registeredAt: -1 })
      .select('-__v');
    
    res.json({
      registrations: registrations.map(registration => ({
        id: registration._id,
        eventId: registration.eventId,
        userId: registration.userId?._id,
        userName: registration.userId?.name,
        userEmail: registration.userEmail,
        photoURL: registration.userId?.photoURL,
        status: registration.status,
        registeredAt: registration.registeredAt,
        paymentId: registration.paymentId
      })),
      totalRegistrations: registrations.length,
      maxAttendees: event.maxAttendees,
      isFull: event.maxAttendees ? registrations.length >= event.maxAttendees : false
    });
  } catch (error) {
    console.error('Get event registrations error:', error);
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Event not found' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to fetch event registrations' 
    });
  }
};
