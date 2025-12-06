import Club from '../models/Club.js';
import Membership from '../models/Membership.js';
import Event from '../models/Event.js';
import User from '../models/User.js';

/**
 * Get all clubs with search, filter, and sort
 * GET /api/clubs
 * Query params: search, category, sort, status
 */
export const getAllClubs = async (req, res) => {
  try {
    const { search, category, sort, status } = req.query;
    
    // Build query
    let query = {};
    
    // Non-admin users can only see approved clubs
    if (!req.user || req.user.role !== 'admin') {
      query.status = 'approved';
    } else if (status) {
      // Admin can filter by status
      query.status = status;
    }
    
    // Search by club name (text search)
    if (search) {
      query.$text = { $search: search };
    }
    
    // Filter by category
    if (category) {
      query.category = category;
    }
    
    // Build sort options
    let sortOptions = {};
    switch (sort) {
      case 'newest':
        sortOptions = { createdAt: -1 };
        break;
      case 'oldest':
        sortOptions = { createdAt: 1 };
        break;
      case 'feeHigh':
        sortOptions = { membershipFee: -1 };
        break;
      case 'feeLow':
        sortOptions = { membershipFee: 1 };
        break;
      default:
        sortOptions = { createdAt: -1 };
    }
    
    // Execute query with population of virtual fields
    const clubs = await Club.find(query)
      .populate('memberCount')
      .populate('eventCount')
      .sort(sortOptions)
      .select('-__v');
    
    res.json({
      clubs: clubs.map(club => ({
        id: club._id,
        clubName: club.clubName,
        description: club.description,
        category: club.category,
        location: club.location,
        bannerImage: club.bannerImage,
        membershipFee: club.membershipFee,
        status: club.status,
        managerEmail: club.managerEmail,
        managerId: club.managerId,
        memberCount: club.memberCount || 0,
        eventCount: club.eventCount || 0,
        createdAt: club.createdAt,
        updatedAt: club.updatedAt
      }))
    });
  } catch (error) {
    console.error('Get all clubs error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to fetch clubs' 
    });
  }
};

/**
 * Get club by ID
 * GET /api/clubs/:id
 */
export const getClubById = async (req, res) => {
  try {
    const { id } = req.params;
    
    const club = await Club.findById(id)
      .populate('memberCount')
      .populate('eventCount')
      .select('-__v');
    
    if (!club) {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    // Non-admin users can only view approved clubs
    if (club.status !== 'approved' && (!req.user || req.user.role !== 'admin')) {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    res.json({
      club: {
        id: club._id,
        clubName: club.clubName,
        description: club.description,
        category: club.category,
        location: club.location,
        bannerImage: club.bannerImage,
        membershipFee: club.membershipFee,
        status: club.status,
        managerEmail: club.managerEmail,
        managerId: club.managerId,
        memberCount: club.memberCount || 0,
        eventCount: club.eventCount || 0,
        createdAt: club.createdAt,
        updatedAt: club.updatedAt
      }
    });
  } catch (error) {
    console.error('Get club by ID error:', error);
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to fetch club' 
    });
  }
};

/**
 * Create a new club (club manager only)
 * POST /api/clubs
 */
export const createClub = async (req, res) => {
  try {
    const { clubName, description, category, location, bannerImage, membershipFee } = req.body;
    
    // Validate required fields
    if (!clubName || !description || !category || !location || !bannerImage) {
      return res.status(400).json({ 
        error: 'All fields are required: clubName, description, category, location, bannerImage' 
      });
    }
    
    // Validate membershipFee
    if (membershipFee !== undefined && membershipFee < 0) {
      return res.status(400).json({ 
        error: 'Membership fee cannot be negative' 
      });
    }
    
    // Get user info from token
    const user = await User.findById(req.user.userId);
    
    if (!user) {
      return res.status(404).json({ 
        error: 'User not found' 
      });
    }
    
    // Create club with status "pending" and manager info
    const club = await Club.create({
      clubName,
      description,
      category,
      location,
      bannerImage,
      membershipFee: membershipFee || 0,
      status: 'pending',
      managerEmail: user.email,
      managerId: user._id
    });
    
    res.status(201).json({
      club: {
        id: club._id,
        clubName: club.clubName,
        description: club.description,
        category: club.category,
        location: club.location,
        bannerImage: club.bannerImage,
        membershipFee: club.membershipFee,
        status: club.status,
        managerEmail: club.managerEmail,
        managerId: club.managerId,
        createdAt: club.createdAt
      },
      message: 'Club created successfully and is pending admin approval'
    });
  } catch (error) {
    console.error('Create club error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to create club' 
    });
  }
};

/**
 * Update club (owner or admin)
 * PATCH /api/clubs/:id
 */
export const updateClub = async (req, res) => {
  try {
    const { id } = req.params;
    const { clubName, description, category, location, bannerImage, membershipFee } = req.body;
    
    // Find club
    const club = await Club.findById(id);
    
    if (!club) {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    // Check authorization: must be club owner or admin
    const isOwner = club.managerEmail === req.user.email;
    const isAdmin = req.user.role === 'admin';
    
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ 
        error: 'Access denied. You can only edit clubs you manage.' 
      });
    }
    
    // Update fields if provided
    if (clubName !== undefined) club.clubName = clubName;
    if (description !== undefined) club.description = description;
    if (category !== undefined) club.category = category;
    if (location !== undefined) club.location = location;
    if (bannerImage !== undefined) club.bannerImage = bannerImage;
    if (membershipFee !== undefined) {
      if (membershipFee < 0) {
        return res.status(400).json({ 
          error: 'Membership fee cannot be negative' 
        });
      }
      club.membershipFee = membershipFee;
    }
    
    club.updatedAt = new Date();
    await club.save();
    
    res.json({
      club: {
        id: club._id,
        clubName: club.clubName,
        description: club.description,
        category: club.category,
        location: club.location,
        bannerImage: club.bannerImage,
        membershipFee: club.membershipFee,
        status: club.status,
        managerEmail: club.managerEmail,
        managerId: club.managerId,
        updatedAt: club.updatedAt
      }
    });
  } catch (error) {
    console.error('Update club error:', error);
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to update club' 
    });
  }
};

/**
 * Update club status (admin only)
 * PATCH /api/clubs/:id/status
 */
export const updateClubStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    
    // Validate status
    const validStatuses = ['pending', 'approved', 'rejected'];
    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({ 
        error: 'Invalid status. Must be one of: pending, approved, rejected' 
      });
    }
    
    // Find and update club
    const club = await Club.findById(id);
    
    if (!club) {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    club.status = status;
    club.updatedAt = new Date();
    await club.save();
    
    res.json({
      club: {
        id: club._id,
        clubName: club.clubName,
        status: club.status,
        updatedAt: club.updatedAt
      },
      message: `Club ${status === 'approved' ? 'approved' : 'rejected'} successfully`
    });
  } catch (error) {
    console.error('Update club status error:', error);
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to update club status' 
    });
  }
};

/**
 * Delete club (owner or admin)
 * DELETE /api/clubs/:id
 */
export const deleteClub = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Find club
    const club = await Club.findById(id);
    
    if (!club) {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    // Check authorization: must be club owner or admin
    const isOwner = club.managerEmail === req.user.email;
    const isAdmin = req.user.role === 'admin';
    
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ 
        error: 'Access denied. You can only delete clubs you manage.' 
      });
    }
    
    // Delete the club
    await Club.findByIdAndDelete(id);
    
    res.json({
      success: true,
      message: 'Club deleted successfully'
    });
  } catch (error) {
    console.error('Delete club error:', error);
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to delete club' 
    });
  }
};

/**
 * Get club members (owner or admin)
 * GET /api/clubs/:id/members
 */
export const getClubMembers = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Find club
    const club = await Club.findById(id);
    
    if (!club) {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    // Check authorization: must be club owner or admin
    const isOwner = club.managerEmail === req.user.email;
    const isAdmin = req.user.role === 'admin';
    
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ 
        error: 'Access denied. You can only view members of clubs you manage.' 
      });
    }
    
    // Get all memberships for this club
    const memberships = await Membership.find({ clubId: id })
      .populate('userId', 'name email photoURL')
      .sort({ joinedAt: -1 })
      .select('-__v');
    
    res.json({
      members: memberships.map(membership => ({
        id: membership._id,
        userId: membership.userId?._id,
        userName: membership.userId?.name,
        userEmail: membership.userEmail,
        photoURL: membership.userId?.photoURL,
        status: membership.status,
        joinedAt: membership.joinedAt,
        expiresAt: membership.expiresAt,
        paymentId: membership.paymentId
      }))
    });
  } catch (error) {
    console.error('Get club members error:', error);
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to fetch club members' 
    });
  }
};

/**
 * Get club events
 * GET /api/clubs/:id/events
 */
export const getClubEvents = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Find club
    const club = await Club.findById(id);
    
    if (!club) {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    // Non-admin users can only view events for approved clubs
    if (club.status !== 'approved' && (!req.user || req.user.role !== 'admin')) {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    // Get all events for this club
    const events = await Event.find({ clubId: id })
      .populate('registrationCount')
      .sort({ eventDate: 1 })
      .select('-__v');
    
    res.json({
      events: events.map(event => ({
        id: event._id,
        clubId: event.clubId,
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
    console.error('Get club events error:', error);
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to fetch club events' 
    });
  }
};
