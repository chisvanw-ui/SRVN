import express, { type Request } from 'express';
import { CrmService } from './crmService.ts';
import { ApiError, createRateLimiter, sendApiError } from './requestControl.ts';

/** Mounted behind Firebase authentication and crm:view. No Firebase work at import time. */
export function createCrmRouter(service = new CrmService()): express.Router {
  const router = express.Router();
  const taxLimiter = createRateLimiter({ maxRequests: 30, windowMs: 60_000 });
  const handle = (run: (request: Request) => Promise<unknown>): express.RequestHandler => async (req, res) => {
    try {
      if (!req.apiIdentity) throw new ApiError(401, 'AUTH_REQUIRED', 'Cần đăng nhập để sử dụng CRM.');
      const result = await run(req);
      if (!res.destroyed && !res.writableEnded) res.json(result);
    } catch (error) { sendApiError(res, error); }
  };
  router.post('/tax-check', taxLimiter, handle((req) => service.taxCheck(req.apiIdentity!, req.body)));
  router.get('/customers/:id/summary', handle((req) => service.summary(req.apiIdentity!, req.params.id)));
  router.post('/customers', handle((req) => service.createCustomer(req.apiIdentity!, req.body)));
  router.patch('/customers/:id/identity', handle((req) => service.updateIdentity(req.apiIdentity!, req.params.id, req.body)));
  router.post('/customers/:id/reassign', handle((req) => service.reassign(req.apiIdentity!, req.params.id, req.body)));
  router.get('/requests', handle((req) => {
    const pending = req.query.pendingOnly;
    if (pending !== undefined && pending !== 'true' && pending !== 'false') throw new ApiError(400, 'INVALID_FILTER', 'Bộ lọc yêu cầu không hợp lệ.');
    return service.listRequests(req.apiIdentity!, req.query.cursor, pending === 'true');
  }));
  router.post('/requests', handle((req) => service.createRequest(req.apiIdentity!, req.body)));
  router.post('/requests/:id/respond', handle((req) => service.respond(req.apiIdentity!, req.params.id, req.body)));
  router.post('/requests/:id/approve', handle((req) => service.approve(req.apiIdentity!, req.params.id, req.body)));
  return router;
}
