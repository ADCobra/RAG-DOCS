import Axios from "axios";

const axios = Axios.create({
  baseURL: "/api/v1", // forwarded to the backend by next.config.ts
});

export default axios;