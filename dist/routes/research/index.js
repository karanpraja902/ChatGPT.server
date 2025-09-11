"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const research_1 = require("../../controllers/research");
const router = (0, express_1.Router)();
// Deep research endpoint
router.post('/deep-research', research_1.deepResearchEndpoint);
// Cancel research endpoint
router.post('/cancel', research_1.cancelResearchEndpoint);
exports.default = router;
