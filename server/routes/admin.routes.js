const router = require('express').Router();
const controller = require('../controllers/admin.controller');
const leaveController = require('../controllers/leave.controller');
const { authenticate, requireRole } = require('../middleware/auth');

router.use(authenticate, requireRole('admin'));

router.get('/employees', controller.listEmployees);
router.post('/employees', controller.createEmployee);
router.put('/employees/:id', controller.updateEmployee);
router.patch('/employees/:id/status', controller.setEmployeeStatus);
router.delete('/employees/:id', controller.deleteEmployee);

router.get('/recap/monthly', controller.monthlyRecap);
router.get('/recap', controller.recap);
router.get('/export.csv', controller.exportCsv);
router.get('/leaves', leaveController.listAllLeaves);
router.patch('/leaves/:id', leaveController.reviewLeave);

router.get('/settings', controller.getSettings);
router.put('/settings', controller.updateSettings);

module.exports = router;
