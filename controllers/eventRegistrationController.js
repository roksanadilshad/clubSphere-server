import EventRegistration from '../models/EventRegistration.js';
import Event from '../models/Event.js';
import Club from '../models/Club.js';
import User from '../models/User.js';

/**
 * Get all event registrations with filters
 * GET /api/event-registrations
 * Query params: userId, eventId, clubId, status
 */
export const getAllEventRegistrations = async (req, res) => {
  try {
    const { userId, eventId, clubId, status } = req.query;
    
    // Build query
    let query = {};
    
    // Filter by userId if provided
    if (userId) {
      query.userId = userId;
    }
    
    // Filter by eventId if provided
    if (eventId) {
      query.eventId = eventId;
    }
    
    // Filter by clubId if provided
    if (clubId) {
      query.clubId = clubId;
    }
    
    // Filter by status if provided
    if (status) {
      const validStatuses = ['registered', 'cancelled'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ 
          error: 'Invalid status. Must be one of: registered, cancelled' 
        });
      }
      query.status = status;
    }
    
    // Execute query with population
    const registrations = await EventRegistration.find(query)
      .populate('userId', 'name email photoURL')
      .populate('eventId', 'title description eventDate location isPaid eventFee maxAttendees')
      .populate('clubId', 'clubName category')
      .sort({ registeredAt: -1 })
      .select('-__v');
    
    res.json({
      registrations: registrations.map(registration => ({
        id: registration._id,
        userId: registration.userId?._id,
        userName: registration.userId?.name,
        userEmail: registration.userEmail,
        photoURL: registration.userId?.photoURL,
        eventId: registration.eventId?._id,
        eventTitle: registration.eventId?.title,
        eventDescription: registration.eventId?.description,
        eventDate: registration.eventId?.eventDate,
        eventLocation: registration.eventId?.location,
        isPaid: registration.eventId?.isPaid,
        eventFee: registration.eventId?.eventFee,
        maxAttendees: registration.eventId?.maxAttendees,
        clubId: registration.clubId?._id,
        clubName: registration.clubId?.clubName,
        clubCategory: registration.clubId?.category,
        status: registration.status,
        paymentId: registration.paymentId,
        registeredAt: registration.registeredAt
      }))
    });
  } catch (error) {
    console.error('Get all event registrations error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to fetch event registrations' 
    });
  }
};

/**
 * Create a new event registration
 * POST /api/event-registrations
 * Body: { eventId, paymentIntentId? }
 */
export const createEventRegistration = async (req, res) => {
  try {
    const { eventId, paymentIntentId } = req.body;
    
    // Validate required fields
    if (!eventId) {
      return res.status(400).json({ 
        error: 'Event ID is required' 
      });
    }
    
    // Get user info from token
    const user = await User.findById(req.user.userId);
    
    if (!user) {
      return res.status(404).json({ 
        error: 'User not found' 
      });
    }
    
    // Find event and populate registrationCount
    const event = await Event.findById(eventId).populate('registrationCount');
    
    if (!event) {
      return res.status(404).json({ 
        error: 'Event not found' 
      });
    }
    
    // Get club to check if it's approved
    const club = await Club.findById(event.clubId);
    
    if (!club) {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    // Check if club is approved
    if (club.status !== 'approved') {
      return res.status(400).json({ 
        error: 'Cannot register for events from clubs that are not approved' 
      });
    }
    
    // Check if user is already registered
    const existingRegistration = await EventRegistration.findOne({
      userId: user._id,
      eventId: eventId,
      status: 'registered'
    });
    
    if (existingRegistration) {
      return res.status(400).json({ 
        error: 'User is already registered for this event' 
      });
    }
    
    // Check maxAttendees validation
    if (event.maxAttendees) {
      // Count current registrations
      const currentRegistrations = await EventRegistration.countDocuments({
        eventId: eventId,
        status: 'registered'
      });
      
      if (currentRegistrations >= event.maxAttendees) {
        return res.status(400).json({ 
          error: 'Event is full. Maximum attendees reached.' 
        });
      }
    }
    
    // Determine registration status based on payment
    let registrationStatus = 'registered';
    
    // If event is paid and no payment intent provided, we should not allow registration
    // (In a real app, payment would be handled before this endpoint is called)
    if (event.isPaid && event.eventFee > 0 && !paymentIntentId) {
      return res.status(400).json({ 
        error: 'Payment is required for this event' 
      });
    }
    
    // Create registration
    const registration = await EventRegistration.create({
      eventId: eventId,
      userEmail: user.email,
      userId: user._id,
      clubId: event.clubId,
      status: registrationStatus,
      paymentId: paymentIntentId || undefined
    });
    
    // Populate the registration with event, club, and user details
    await registration.populate('userId', 'name email photoURL');
    await registration.populate('eventId', 'title description eventDate location isPaid eventFee');
    await registration.populate('clubId', 'clubName category');
    
    res.status(201).json({
      registration: {
        id: registration._id,
        userId: registration.userId._id,
        userName: registration.userId.name,
        userEmail: registration.userEmail,
        eventId: registration.eventId._id,
        eventTitle: registration.eventId.title,
        eventDate: registration.eventId.eventDate,
        clubId: registration.clubId._id,
        clubName: registration.clubId.clubName,
        status: registration.status,
        paymentId: registration.paymentId,
        registeredAt: registration.registeredAt
      },
      message: 'Event registration created successfully'
    });
  } catch (error) {
    console.error('Create event registration error:', error);
    
    // Handle duplicate registration error
    if (error.code === 'DUPLICATE_REGISTRATION' || error.code === 11000) {
      return res.status(400).json({ 
        error: 'User is already registered for this event' 
      });
    }
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Invalid event ID' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to create event registration' 
    });
  }
};

/**
 * Get user's registered events (my events)
 * GET /api/event-registrations/my-events
 */
export const getMyEvents = async (req, res) => {
  try {
    // Get user info from token
    const user = await User.findById(req.user.userId);
    
    if (!user) {
      return res.status(404).json({ 
        error: 'User not found' 
      });
    }
    
    // Find all registrations for the user
    const registrations = await EventRegistration.find({
      userId: user._id,
      status: 'registered'
    })
      .populate('eventId', 'title description eventDate location isPaid eventFee maxAttendees')
      .populate('clubId', 'clubName category location bannerImage')
      .sort({ registeredAt: -1 })
      .select('-__v');
    
    res.json({
      events: registrations.map(registration => ({
        registrationId: registration._id,
        eventId: registration.eventId._id,
        eventTitle: registration.eventId.title,
        description: registration.eventId.description,
        eventDate: registration.eventId.eventDate,
        location: registration.eventId.location,
        isPaid: registration.eventId.isPaid,
        eventFee: registration.eventId.eventFee,
        maxAttendees: registration.eventId.maxAttendees,
        clubId: registration.clubId._id,
        clubName: registration.clubId.clubName,
        clubCategory: registration.clubId.category,
        clubLocation: registration.clubId.location,
        clubBannerImage: registration.clubId.bannerImage,
        status: registration.status,
        registeredAt: registration.registeredAt,
        paymentId: registration.paymentId
      }))
    });
  } catch (error) {
    console.error('Get my events error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to fetch user events' 
    });
  }
};
