"use client";

import RoleGate from "../components/RoleGate";
import PricingPage from "../pricing/page";

export default function PricingManagerPage() {
  return <RoleGate allowed={["PRICING_MANAGER"]}><PricingPage /></RoleGate>;
}
