import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import aiRouter from "./ai";
import householdAuthRouter from "./household-auth";
import householdsRouter from "./households";
import inviteRouter from "./invite";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(aiRouter);
router.use(householdAuthRouter);
router.use(householdsRouter);
router.use(inviteRouter);

export default router;
