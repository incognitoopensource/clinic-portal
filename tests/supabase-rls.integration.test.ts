import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { getOptionalPublicEnv } from "@/lib/env";

const publicEnv = getOptionalPublicEnv();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const canRunLiveDbTests = Boolean(publicEnv && serviceRoleKey);

describe.skipIf(!canRunLiveDbTests)(
  "Supabase live RLS, trigger & RPC integration",
  () => {
    it("allows anon count check on profiles with 0 visible rows and enforces signup/booking invariants", async () => {
      const anonClient = createClient(publicEnv!.url, publicEnv!.anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const { data: anonProfiles, error: anonError } = await anonClient
        .from("profiles")
        .select("id");
      expect(anonError).toBeNull();
      expect(anonProfiles).toEqual([]);

      const adminClient = createClient(publicEnv!.url, serviceRoleKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const suffix = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
      const patientEmail = `rls-patient-${suffix}@clinic.local`;
      const doctorEmail = `rls-doctor-${suffix}@clinic.local`;
      const password = "TestClinicUser123!";

      let patientId: string | undefined;
      let doctorId: string | undefined;
      let slotId: string | undefined;

      try {
        const { data: patientUser, error: patientErr } =
          await adminClient.auth.admin.createUser({
            email: patientEmail,
            password,
            email_confirm: true,
            user_metadata: { full_name: "RLS Patient", role: "admin" },
          });
        expect(patientErr).toBeNull();
        patientId = patientUser.user?.id;
        expect(patientId).toBeTruthy();

        const { data: createdProfile, error: profileErr } = await adminClient
          .from("profiles")
          .select("role, status")
          .eq("id", patientId!)
          .single();
        expect(profileErr).toBeNull();
        expect(createdProfile).toEqual({ role: "patient", status: "active" });

        const { data: doctorUser, error: docErr } =
          await adminClient.auth.admin.createUser({
            email: doctorEmail,
            password,
            email_confirm: true,
            user_metadata: { full_name: "Dr. RLS" },
          });
        expect(docErr).toBeNull();
        doctorId = doctorUser.user?.id;

        const { error: promoteErr } = await adminClient
          .from("profiles")
          .update({ role: "doctor" })
          .eq("id", doctorId!);
        expect(promoteErr).toBeNull();

        const start = new Date(Date.now() + 3_600_000).toISOString();
        const end = new Date(Date.now() + 5_400_000).toISOString();

        const { data: insertedSlot, error: slotErr } = await adminClient
          .from("slots")
          .insert({
            doctor_id: doctorId!,
            starts_at: start,
            ends_at: end,
            status: "available",
          })
          .select("id")
          .single();
        expect(slotErr).toBeNull();
        slotId = insertedSlot!.id;

        const patientClient = createClient(publicEnv!.url, publicEnv!.anonKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        const { error: signInErr } =
          await patientClient.auth.signInWithPassword({
            email: patientEmail,
            password,
          });
        expect(signInErr).toBeNull();

        const { data: booked, error: bookErr } = await patientClient.rpc(
          "book_appointment_slot",
          {
            p_slot_id: slotId,
            p_reason_for_visit: "Checkup",
          },
        );
        expect(bookErr).toBeNull();
        expect(booked).toBeTruthy();

        const { error: secondBookErr } = await patientClient.rpc(
          "book_appointment_slot",
          {
            p_slot_id: slotId,
            p_reason_for_visit: "Double book attempt",
          },
        );
        expect(secondBookErr).not.toBeNull();

        const { error: cancelErr } = await patientClient
          .from("appointments")
          .update({ status: "cancelled" })
          .eq("id", (booked as { id: string }).id);
        expect(cancelErr).toBeNull();

        const { data: releasedSlot } = await adminClient
          .from("slots")
          .select("status")
          .eq("id", slotId)
          .single();
        expect(releasedSlot).toEqual({ status: "available" });
      } finally {
        if (slotId) {
          await adminClient.from("appointments").delete().eq("slot_id", slotId);
          await adminClient.from("slots").delete().eq("id", slotId);
        }
        if (patientId) {
          await adminClient.auth.admin.deleteUser(patientId);
        }
        if (doctorId) {
          await adminClient.auth.admin.deleteUser(doctorId);
        }
      }
    });
  },
);
