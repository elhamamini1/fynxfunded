import "./prices";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import "@/index.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import DemoTerminal from "@/trade-demo/DemoTerminal";
import TradeCharts from "@/pages/TradeCharts";
import TradeWelcome from "@/pages/TradeWelcome";

createRoot(document.getElementById("root")!).render(<ThemeProvider><BrowserRouter><Routes>
  <Route path="/trade" element={<TradeWelcome />} /><Route path="/trade/charts" element={<TradeCharts />} /><Route path="/trade/demo" element={<DemoTerminal />} /><Route path="*" element={<Navigate to="/trade/demo" replace />} />
</Routes></BrowserRouter><Toaster position="top-center" /></ThemeProvider>);
