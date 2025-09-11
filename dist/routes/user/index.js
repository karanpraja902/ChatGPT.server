"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const user_1 = require("../../controllers/user");
const router = (0, express_1.Router)();
// Handle requests to /api/user/ without userId
router.get('/', (req, res) => {
    res.status(400).json({
        success: false,
        error: 'User ID is required. Please provide a userId in the URL path.'
    });
});
// Get user profile
router.get('/:userId', user_1.getUserProfile);
// Update user profile
router.put('/:userId', user_1.updateUserProfile);
// Get user statistics
router.get('/:userId/stats', user_1.getUserStats);
exports.default = router;
