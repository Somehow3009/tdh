"use client";

import RoleGate from "../components/RoleGate";
import TechnicalPage from "../technical/page";

export default function TechnicalManagerPage() {
  return <RoleGate allowed={["TECH_MANAGER"]}><TechnicalPage /></RoleGate>;
}
