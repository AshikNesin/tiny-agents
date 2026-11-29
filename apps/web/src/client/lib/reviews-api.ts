import { reviewEndpoints } from "../../shared/api/reviews";
import { client } from "./endpoint-client";

export const reviewsApi = client(reviewEndpoints);
