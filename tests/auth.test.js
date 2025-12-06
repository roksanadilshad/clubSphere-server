import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateToken, verifyToken } from '../utils/jwt.js';

describe('JWT Utility Functions', () => {
  const originalEnv = process.env.JWT_SECRET;

  beforeEach(() => {
    // Set JWT_SECRET for tests
    process.env.JWT_SECRET = 'test_secret_key_for_testing';
  });

  afterEach(() => {
    // Restore original JWT_SECRET
    process.env.JWT_SECRET = originalEnv;
  });

  describe('generateToken', () => {
    it('should generate a valid JWT token', () => {
      const payload = {
        userId: '123',
        email: 'test@example.com',
        role: 'member',
        firebaseUid: 'firebase123'
      };

      const token = generateToken(payload);
      
      expect(token).toBeDefined();
      expect(typeof token).toBe('string');
      expect(token.split('.')).toHaveLength(3); // JWT has 3 parts
    });

    it('should throw error if JWT_SECRET is not defined', () => {
      delete process.env.JWT_SECRET;
      
      const payload = { userId: '123' };
      
      expect(() => generateToken(payload)).toThrow('JWT_SECRET is not defined');
    });
  });

  describe('verifyToken', () => {
    it('should verify a valid token and return payload', () => {
      const payload = {
        userId: '123',
        email: 'test@example.com',
        role: 'member',
        firebaseUid: 'firebase123'
      };

      const token = generateToken(payload);
      const decoded = verifyToken(token);
      
      expect(decoded.userId).toBe(payload.userId);
      expect(decoded.email).toBe(payload.email);
      expect(decoded.role).toBe(payload.role);
      expect(decoded.firebaseUid).toBe(payload.firebaseUid);
    });

    it('should throw error for invalid token', () => {
      const invalidToken = 'invalid.token.here';
      
      expect(() => verifyToken(invalidToken)).toThrow('Invalid token');
    });

    it('should throw error if JWT_SECRET is not defined', () => {
      delete process.env.JWT_SECRET;
      
      const token = 'some.token.here';
      
      expect(() => verifyToken(token)).toThrow('JWT_SECRET is not defined');
    });
  });
});

describe('Auth Middleware', () => {
  let mockReq;
  let mockRes;
  let mockNext;

  beforeEach(async () => {
    process.env.JWT_SECRET = 'test_secret_key_for_testing';
    
    mockReq = {
      headers: {}
    };
    
    mockRes = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis()
    };
    
    mockNext = vi.fn();
  });

  it('should attach user info to request for valid token', async () => {
    const { default: authMiddleware } = await import('../middleware/authMiddleware.js');
    
    const payload = {
      userId: '123',
      email: 'test@example.com',
      role: 'member',
      firebaseUid: 'firebase123'
    };

    const token = generateToken(payload);
    mockReq.headers.authorization = `Bearer ${token}`;

    authMiddleware(mockReq, mockRes, mockNext);

    expect(mockNext).toHaveBeenCalled();
    expect(mockReq.user).toBeDefined();
    expect(mockReq.user.userId).toBe(payload.userId);
    expect(mockReq.user.email).toBe(payload.email);
    expect(mockReq.user.role).toBe(payload.role);
  });

  it('should return 401 for missing authorization header', async () => {
    const { default: authMiddleware } = await import('../middleware/authMiddleware.js');
    
    authMiddleware(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith({
      error: 'No authorization token provided'
    });
    expect(mockNext).not.toHaveBeenCalled();
  });

  it('should return 401 for invalid token format', async () => {
    const { default: authMiddleware } = await import('../middleware/authMiddleware.js');
    
    mockReq.headers.authorization = 'InvalidFormat token';

    authMiddleware(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith({
      error: 'Invalid authorization format. Use: Bearer <token>'
    });
    expect(mockNext).not.toHaveBeenCalled();
  });
});

describe('Role Middleware', () => {
  let mockReq;
  let mockRes;
  let mockNext;

  beforeEach(async () => {
    mockReq = {
      user: {
        userId: '123',
        email: 'test@example.com',
        role: 'member',
        firebaseUid: 'firebase123'
      }
    };
    
    mockRes = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis()
    };
    
    mockNext = vi.fn();
  });

  it('should allow access for user with correct role', async () => {
    const { default: roleMiddleware } = await import('../middleware/roleMiddleware.js');
    
    const middleware = roleMiddleware(['member', 'admin']);
    middleware(mockReq, mockRes, mockNext);

    expect(mockNext).toHaveBeenCalled();
    expect(mockRes.status).not.toHaveBeenCalled();
  });

  it('should deny access for user without correct role', async () => {
    const { default: roleMiddleware } = await import('../middleware/roleMiddleware.js');
    
    const middleware = roleMiddleware(['admin', 'clubManager']);
    middleware(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(403);
    expect(mockRes.json).toHaveBeenCalledWith({
      error: 'Access denied. Insufficient permissions.'
    });
    expect(mockNext).not.toHaveBeenCalled();
  });

  it('should return 401 if user is not authenticated', async () => {
    const { default: roleMiddleware } = await import('../middleware/roleMiddleware.js');
    
    delete mockReq.user;
    
    const middleware = roleMiddleware(['admin']);
    middleware(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith({
      error: 'Authentication required'
    });
    expect(mockNext).not.toHaveBeenCalled();
  });
});
