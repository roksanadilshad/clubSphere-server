import mongoose from 'mongoose';
import User from '../models/User.js';
import Club from '../models/Club.js';
import Membership from '../models/Membership.js';
import Event from '../models/Event.js';
import EventRegistration from '../models/EventRegistration.js';
import Payment from '../models/Payment.js';

/**
 * Get admin statistics
 * GET /api/stats/admin
 * Auth: Admin only
 */
export const getAdminStats = async (req, res) => {
  try {
    // Total users count
    const totalUsers = await User.countDocuments();

    // Total clubs by status
    const clubsByStatus = await Club.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ]);

    // Convert array to object for easier access
    const totalClubs = {
      pending: 0,
      approved: 0,
      rejected: 0
    };
    
    clubsByStatus.forEach(item => {
      totalClubs[item._id] = item.count;
    });

    // Total memberships count
    const totalMemberships = await Membership.countDocuments({ status: 'active' });

    // Total events count
    const totalEvents = await Event.countDocuments();

    // Total payment amount (only succeeded payments)
    const paymentStats = await Payment.aggregate([
      {
        $match: { status: 'succeeded' }
      },
      {
        $group: {
          _id: null,
          totalAmount: { $sum: '$amount' }
        }
      }
    ]);

    const totalPayments = paymentStats.length > 0 ? paymentStats[0].totalAmount : 0;

    // Payments over time (last 12 months)
    const twelveMonthsAgo = new Date();
    twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12);

    const paymentsOverTime = await Payment.aggregate([
      {
        $match: {
          status: 'succeeded',
          createdAt: { $gte: twelveMonthsAgo }
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          amount: { $sum: '$amount' },
          count: { $sum: 1 }
        }
      },
      {
        $sort: { '_id.year': 1, '_id.month': 1 }
      },
      {
        $project: {
          _id: 0,
          year: '$_id.year',
          month: '$_id.month',
          amount: 1,
          count: 1
        }
      }
    ]);

    res.json({
      totalUsers,
      totalClubs,
      totalMemberships,
      totalEvents,
      totalPayments,
      paymentsOverTime
    });
  } catch (error) {
    console.error('Get admin stats error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to fetch admin statistics' 
    });
  }
};

/**
 * Get club manager statistics
 * GET /api/stats/manager
 * Auth: Club Manager only
 */
export const getManagerStats = async (req, res) => {
  try {
    const managerEmail = req.user.email;

    // Count clubs managed by this manager
    const clubsManaged = await Club.countDocuments({ 
      managerEmail,
      status: { $in: ['pending', 'approved'] }
    });

    // Get all club IDs managed by this manager
    const managedClubs = await Club.find({ 
      managerEmail,
      status: { $in: ['pending', 'approved'] }
    }).select('_id');
    
    const clubIds = managedClubs.map(club => club._id);

    // Total members across all managed clubs
    const totalMembers = await Membership.countDocuments({
      clubId: { $in: clubIds },
      status: 'active'
    });

    // Total events created for managed clubs
    const totalEvents = await Event.countDocuments({
      clubId: { $in: clubIds }
    });

    // Total revenue from payments for managed clubs
    const revenueStats = await Payment.aggregate([
      {
        $match: {
          clubId: { $in: clubIds },
          status: 'succeeded'
        }
      },
      {
        $group: {
          _id: null,
          totalRevenue: { $sum: '$amount' }
        }
      }
    ]);

    const totalRevenue = revenueStats.length > 0 ? revenueStats[0].totalRevenue : 0;

    res.json({
      clubsManaged,
      totalMembers,
      totalEvents,
      totalRevenue
    });
  } catch (error) {
    console.error('Get manager stats error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to fetch manager statistics' 
    });
  }
};

/**
 * Get member statistics
 * GET /api/stats/member
 * Auth: Required (any authenticated user)
 */
export const getMemberStats = async (req, res) => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user.userId);

    // Count clubs joined (active memberships)
    const clubsJoined = await Membership.countDocuments({
      userId,
      status: 'active'
    });

    // Count events registered
    const eventsRegistered = await EventRegistration.countDocuments({
      userId,
      status: 'registered'
    });

    // Get upcoming events (events in the future that user is registered for)
    const now = new Date();
    
    const upcomingEvents = await EventRegistration.aggregate([
      {
        $match: {
          userId: userId,
          status: 'registered'
        }
      },
      {
        $lookup: {
          from: 'events',
          localField: 'eventId',
          foreignField: '_id',
          as: 'event'
        }
      },
      {
        $unwind: '$event'
      },
      {
        $match: {
          'event.eventDate': { $gte: now }
        }
      },
      {
        $lookup: {
          from: 'clubs',
          localField: 'event.clubId',
          foreignField: '_id',
          as: 'club'
        }
      },
      {
        $unwind: '$club'
      },
      {
        $sort: { 'event.eventDate': 1 }
      },
      {
        $limit: 5
      },
      {
        $project: {
          _id: 0,
          eventId: '$event._id',
          title: '$event.title',
          eventDate: '$event.eventDate',
          location: '$event.location',
          clubName: '$club.clubName',
          isPaid: '$event.isPaid',
          eventFee: '$event.eventFee'
        }
      }
    ]);

    res.json({
      clubsJoined,
      eventsRegistered,
      upcomingEvents
    });
  } catch (error) {
    console.error('Get member stats error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to fetch member statistics' 
    });
  }
};
