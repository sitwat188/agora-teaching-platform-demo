import { Router } from "express";
import {
  generateTokenHandler,
  generateRtmTokenHandler,
} from "../controllers/tokenController";

const router = Router();

router.post("/generate-token", generateTokenHandler);
router.post("/generate-rtm-token", generateRtmTokenHandler);

export default router;
