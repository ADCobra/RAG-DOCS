import { useCallback, useEffect, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { isAxiosError } from "axios";
import { toast } from "sonner";
import { errorMessage } from "@/lib/errorMessage";
import axios from "@/store/axios";
import { addAnalysis, removeJob, updateJob } from "@/store/slices/chatSlice";
import { AppDispatch, RootState } from "@/store/store";
import { jobT } from "@/store/types/chatTypes";

const CHECK_EVERY = 2000;

/**
 * Follows the reviews of a contract that run in the background, also after the
 * page was closed and opened again. Updates come over a WebSocket. Some hosts
 * don't pass those on, so without one it asks the server every two seconds.
 */
export const useReviewJobs = (chatId: string): jobT[] => {
  const jobs = useSelector((s: RootState) => s.chat.jobs);
  const dispatch = useDispatch<AppDispatch>();
  const checking = useRef(new Set<string>());
  const latest = useRef(jobs);
  useEffect(() => {
    latest.current = jobs;
  }, [jobs]);

  const check = useCallback(
    async (id: string) => {
      if (checking.current.has(id)) return;
      checking.current.add(id);
      try {
        const { data } = await axios.get(`/chat/${chatId}/review/${id}`);
        const job: jobT = data.job;
        if (job.state === "done" && data.analysis) {
          dispatch(addAnalysis(data.analysis));
          dispatch(removeJob(id));
        } else if (job.state === "failed" || job.state === "done") {
          dispatch(removeJob(id));
          toast.error("The review could not be completed. Please try again.");
        } else {
          dispatch(updateJob(job));
        }
      } catch (error) {
        // After any other failure, such as a lost connection, the next check tries again.
        if (isAxiosError(error) && [401, 404].includes(error.response?.status ?? 0)) {
          dispatch(removeJob(id));
          toast.error(errorMessage(error));
        }
      } finally {
        checking.current.delete(id);
      }
    },
    [chatId, dispatch],
  );

  const waiting = jobs.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const checkAll = () => latest.current.forEach(({ id }) => check(id));
    const { protocol, host } = window.location;
    const socket = new WebSocket(`${protocol === "https:" ? "wss" : "ws"}://${host}/api/v1/live`);
    socket.onopen = checkAll; // for anything that happened before it opened
    socket.onmessage = ({ data }) => {
      const { type, job } = JSON.parse(data);
      if (type !== "job" || !latest.current.some(({ id }) => id === job.id)) return;
      if (job.state === "done" || job.state === "failed") check(job.id);
      else dispatch(updateJob(job));
    };
    const timer = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) checkAll();
    }, CHECK_EVERY);
    return () => {
      clearInterval(timer);
      socket.onmessage = null;
      socket.close();
    };
  }, [waiting, check, dispatch]);

  return jobs;
};
