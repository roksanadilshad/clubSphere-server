import Membership from '../models/Membership.js';
import Club from '../models/Club.js';
import User from '../models/User.js';

/**
 * Get all memberships with filters
 * GET /api/memberships
 * Query params: userId, clubId, status
 */
export const getAllMemberships = async (req, res) => {
  try {
    const { userId, clubId, status } = req.query;
    
    // Build query
    let query = {};
    
    // Filter by userId if provided
    if (userId) {
      query.userId = userId;
    }
    
    // Filter by clubId if provided
    if (clubId) {
      query.clubId = clubId;
    }
    
    // Filter by status if provided
    if (status) {
      const validStatuses = ['active', 'expired', 'pendingPayment'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ 
          error: 'Invalid status. Must be one of: active, expired, pendingPayment' 
        });
      }
      query.status = status;
    }
    
    // Execute query with population
    const memberships = await Membership.find(query)
      .populate('userId', 'name email photoURL')
      .populate('clubId', 'clubName category location bannerImage membershipFee')
      .sort({ joinedAt: -1 })
      .select('-__v');
    
    res.json({
      memberships: memberships.map(membership => ({
        id: membership._id,
        userId: membership.userId?._id,
        userName: membership.userId?.name,
        userEmail: membership.userEmail,
        photoURL: membership.userId?.photoURL,
        clubId: membership.clubId?._id,
        clubName: membership.clubId?.clubName,
        clubCategory: membership.clubId?.category,
        clubLocation: membership.clubId?.location,
        clubBannerImage: membership.clubId?.bannerImage,
        membershipFee: membership.clubId?.membershipFee,
        status: membership.status,
        paymentId: membership.paymentId,
        joinedAt: membership.joinedAt,
        expiresAt: membership.expiresAt
      }))
    });
  } catch (error) {
    console.error('Get all memberships error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to fetch memberships' 
    });
  }
};

/**
 * Create a new membership
 * POST /api/memberships
 * Body: { clubId, paymentIntentId? }
 */
export const createMembership = async (req, res) => {
  try {
    const { clubId, paymentIntentId } = req.body;
    
    // Validate required fields
    if (!clubId) {
      return res.status(400).json({ 
        error: 'Club ID is required' 
      });
    }
    
    // Get user info from token
    const user = await User.findById(req.user.userId);
    
    if (!user) {
      return res.status(404).json({ 
        error: 'User not found' 
      });
    }
    
    // Find club
    const club = await Club.findById(clubId);
    
    if (!club) {
      return res.status(404).json({ 
        error: 'Club not found' 
      });
    }
    
    // Check if club is approved
    if (club.status !== 'approved') {
      return res.status(400).json({ 
        error: 'Cannot join a club that is not approved' 
      });
    }
    
    // Check if user is already a member
    const existingMembership = await Membership.findOne({
      userId: user._id,
      clubId: clubId,
      status: 'active'
    });
    
    if (existingMembership) {
      return res.status(400).json({ 
        error: 'User is already an active member of this club' 
      });
    }
    
    // Determine membership status based on payment
    let membershipStatus = 'active';
    
    // If club has a fee and no payment intent provided, set status to pendingPayment
    if (club.membershipFee > 0 && !paymentIntentId) {
      membershipStatus = 'pendingPayment';
    }
    
    // Create membership
    const membership = await Membership.create({
      userEmail: user.email,
      userId: user._id,
      clubId: clubId,
      status: membershipStatus,
      paymentId: paymentIntentId || undefined
    });
    
    // Populate the membership with club and user details
    await membership.populate('userId', 'name email photoURL');
    await membership.populate('clubId', 'clubName category location bannerImage membershipFee');
    
    res.status(201).json({
      membership: {
        id: membership._id,
        userId: membership.userId._id,
        userName: membership.userId.name,
        userEmail: membership.userEmail,
        clubId: membership.clubId._id,
        clubName: membership.clubId.clubName,
        status: membership.status,
        paymentId: membership.paymentId,
        joinedAt: membership.joinedAt
      },
      message: membershipStatus === 'active' 
        ? 'Membership created successfully' 
        : 'Membership pending payment'
    });
  } catch (error) {
    console.error('Create membership error:', error);
    
    // Handle duplicate membership error
    if (error.code === 'DUPLICATE_MEMBERSHIP' || error.code === 11000) {
      return res.status(400).json({ 
        error: 'User is already an active member of this club' 
      });
    }
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Invalid club ID' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to create membership' 
    });
  }
};

/**
 * Update membership status (manager or admin)
 * PATCH /api/memberships/:id
 * Body: { status }
 */
export const updateMembership = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    
    // Validate status
    const validStatuses = ['active', 'expired', 'pendingPayment'];
    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({ 
        error: 'Invalid status. Must be one of: active, expired, pendingPayment' 
      });
    }
    
    // Find membership
    const membership = await Membership.findById(id).populate('clubId');
    
    if (!membership) {
      return res.status(404).json({ 
        error: 'Membership not found' 
      });
    }
    
    // Check authorization: must be club manager or admin
    const isManager = membership.clubId.managerEmail === req.user.email;
    const isAdmin = req.user.role === 'admin';
    
    if (!isManager && !isAdmin) {
      return res.status(403).json({ 
        error: 'Access denied. You can only manage memberships for clubs you manage.' 
      });
    }
    
    // Update status
    membership.status = status;
    await membership.save();
    
    // Populate for response
    await membership.populate('userId', 'name email photoURL');
    await membership.populate('clubId', 'clubName category location');
    
    res.json({
      membership: {
        id: membership._id,
        userId: membership.userId._id,
        userName: membership.userId.name,
        userEmail: membership.userEmail,
        clubId: membership.clubId._id,
        clubName: membership.clubId.clubName,
        status: membership.status,
        joinedAt: membership.joinedAt,
        expiresAt: membership.expiresAt
      },
      message: 'Membership status updated successfully'
    });
  } catch (error) {
    console.error('Update membership error:', error);
    
    // Handle invalid ObjectId
    if (error.name === 'CastError') {
      return res.status(404).json({ 
        error: 'Membership not found' 
      });
    }
    
    res.status(500).json({ 
      error: error.message || 'Failed to update membership' 
    });
  }
};

/**
 * Get user's clubs (my clubs)
 * GET /api/memberships/my-clubs
 */
export const getMyClubs = async (req, res) => {
  try {
    // Get user info from token
    const user = await User.findById(req.user.userId);
    
    if (!user) {
      return res.status(404).json({ 
        error: 'User not found' 
      });
    }
    
    // Find all active memberships for the user
    const memberships = await Membership.find({
      userId: user._id,
      status: 'active'
    })
      .populate('clubId', 'clubName description category location bannerImage membershipFee managerEmail')
      .sort({ joinedAt: -1 })
      .select('-__v');
    
    res.json({
      clubs: memberships.map(membership => ({
        membershipId: membership._id,
        clubId: membership.clubId._id,
        clubName: membership.clubId.clubName,
        description: membership.clubId.description,
        category: membership.clubId.category,
        location: membership.clubId.location,
        bannerImage: membership.clubId.bannerImage,
        membershipFee: membership.clubId.membershipFee,
        managerEmail: membership.clubId.managerEmail,
        status: membership.status,
        joinedAt: membership.joinedAt,
        paymentId: membership.paymentId
      }))
    });
  } catch (error) {
    console.error('Get my clubs error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to fetch user clubs' 
    });
  }
};
