import { Router } from 'express';
import { deepResearchEndpoint, cancelResearchEndpoint } from '../../controllers/research';

const router = Router();

// Deep research endpoint
router.post('/deep-research', deepResearchEndpoint);

// Cancel research endpoint
router.post('/cancel', cancelResearchEndpoint);

export default router;
