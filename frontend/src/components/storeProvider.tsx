"use client";

import { loadUserHandler } from "@/store/slices/userSlice";
import store from "@/store/store";
import { useEffect } from "react";
import { Provider } from "react-redux";

const StoreProvider = ({ children }: { children: React.ReactNode }) => {
  useEffect(() => {
    store.dispatch(loadUserHandler());
  }, []);

  return <Provider store={store}>{children}</Provider>;
};

export default StoreProvider;
