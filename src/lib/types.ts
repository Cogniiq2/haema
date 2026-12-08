export type DonationType = "ersttermin" | "vollblut" | "plasma";
export const DONATION_LABEL_DE: Record<DonationType, string> = {
  ersttermin: "Ersttermin", vollblut: "Vollblutspende", plasma: "Plasmaspende",
};
export const DONATION_LABEL_EN: Record<DonationType, string> = {
  ersttermin: "first-time appointment", vollblut: "whole blood donation", plasma: "plasma donation",
};

export interface DashCenter {
  id: number; slug: string; name: string;
  totalSlots: number; freeSlots: number; activeAppointments: number;
}
export interface DashSlot {
  id: number; centerId: number; startsAt: string; day: string;
  type: DonationType; capacity: number; booked: number;
  past: boolean;
}
export interface DashAppointment {
  id: number; reference: string; donor: string; donorOrigin: "seed" | "voice";
  type: DonationType; centerId: number; centerName: string;
  startsAt: string; day: string; slotId: number;
  status: "confirmed" | "cancelled";
  /** true when the appointment was created through the assistant in this dataset (has a booking event) */
  live: boolean;
  rescheduled: boolean; previous: { centerName: string; startsAt: string } | null;
  createdAt: string; updatedAt: string;
}
export type DashEventType =
  | "appointment_booked" | "appointment_rescheduled" | "appointment_cancelled"
  | "callback_requested" | "donor_registered";
export interface DashEvent {
  id: number; type: DashEventType; at: string;
  appointmentId: number | null; donor: string | null;
  detail: string; previousDetail: string | null;
}
export interface DashboardData {
  serverTime: string; berlinNow: string; today: string;
  version: number; resetCount: number;
  days: string[];
  centers: DashCenter[];
  slots: DashSlot[];
  appointments: DashAppointment[];
  events: DashEvent[];
  callbacksOpen: number;
}
