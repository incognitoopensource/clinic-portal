import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { getOptionalPublicEnv } from "@/lib/env";

const publicEnv = getOptionalPublicEnv();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
// Opt-in: `npm test`/`npm run verify` runs with the developer's shell env, which
// may hold production credentials. Requiring this flag keeps the pre-deploy
// gate from writing demo rows to a live clinic project.
const liveOptIn = process.env.RUN_LIVE_DB_TESTS?.trim() === "1";
const canRunLiveDbTests = Boolean(publicEnv && serviceRoleKey && liveOptIn);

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

    it("keeps order rows patient-scoped and the clinic-files bucket private", async () => {
      const adminClient = createClient(publicEnv!.url, serviceRoleKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const suffix = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
      const patientEmail = `rls-orders-patient-${suffix}@clinic.local`;
      const otherEmail = `rls-orders-other-${suffix}@clinic.local`;
      const doctorEmail = `rls-orders-doctor-${suffix}@clinic.local`;
      const password = "TestClinicUser123!";

      const userIds: string[] = [];
      let slotId: string | undefined;
      let appointmentId: string | undefined;

      try {
        const { data: bucket, error: bucketErr } = await adminClient.storage
          .getBucket("clinic-files");
        expect(bucketErr).toBeNull();
        // AD-4: clinical files are never public, even when RLS is bypassed.
        expect((bucket as unknown as { public?: boolean } | null)?.public).toBe(
          false,
        );

        const makeUser = async (email: string, fullName: string) => {
          const { data, error } = await adminClient.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
            user_metadata: { full_name: fullName },
          });
          expect(error).toBeNull();
          userIds.push(data.user!.id);
          return data.user!.id;
        };

        const patientId = await makeUser(patientEmail, "RLS Orders Patient");
        await makeUser(otherEmail, "RLS Other Patient");
        const doctorId = await makeUser(doctorEmail, "RLS Orders Doctor");

        const { error: promoteErr } = await adminClient
          .from("profiles")
          .update({ role: "doctor" })
          .eq("id", doctorId);
        expect(promoteErr).toBeNull();

        const slotStart = new Date(Date.now() + 86_400_000);
        const { data: insertedSlot, error: slotErr } = await adminClient
          .from("slots")
          .insert({
            doctor_id: doctorId,
            starts_at: slotStart.toISOString(),
            ends_at: new Date(slotStart.getTime() + 1_800_000).toISOString(),
            status: "available",
          })
          .select("id")
          .single();
        expect(slotErr).toBeNull();
        slotId = insertedSlot!.id;

        // Migration 0004 refuses a direct insert with status "booked", so the
        // slot is booked in a second statement.
        const { error: bookSlotErr } = await adminClient
          .from("slots")
          .update({ status: "booked" })
          .eq("id", slotId);
        expect(bookSlotErr).toBeNull();

        const { data: appointment, error: appointmentErr } = await adminClient
          .from("appointments")
          .insert({
            slot_id: slotId,
            patient_id: patientId,
            doctor_id: doctorId,
            status: "scheduled",
            reason_for_visit: "RLS order isolation",
          })
          .select("id")
          .single();
        expect(appointmentErr).toBeNull();
        appointmentId = appointment!.id;

        const { error: pharmacyErr } = await adminClient
          .from("pharmacy_orders")
          .insert({
            appointment_id: appointmentId,
            patient_id: patientId,
            doctor_id: doctorId,
            items: [
              {
                medicineName: "Paracetamol",
                dosage: "500 mg",
                frequency: "As needed",
                duration: "2 days",
              },
            ],
          });
        expect(pharmacyErr).toBeNull();

        const { error: labErr } = await adminClient.from("lab_orders").insert({
          appointment_id: appointmentId,
          patient_id: patientId,
          doctor_id: doctorId,
          test_name: "Blood Sugar",
        });
        expect(labErr).toBeNull();

        const signIn = async (email: string) => {
          const client = createClient(publicEnv!.url, publicEnv!.anonKey, {
            auth: { autoRefreshToken: false, persistSession: false },
          });
          const { error } = await client.auth.signInWithPassword({
            email,
            password,
          });
          expect(error).toBeNull();
          return client;
        };

        const ownerClient = await signIn(patientEmail);
        const otherClient = await signIn(otherEmail);

        const { data: ownOrders, error: ownErr } = await ownerClient
          .from("pharmacy_orders")
          .select("id, appointment_id");
        expect(ownErr).toBeNull();
        expect(ownOrders).toHaveLength(1);
        expect(ownOrders![0]!.appointment_id).toBe(appointmentId);

        const { data: ownTests, error: ownTestErr } = await ownerClient
          .from("lab_orders")
          .select("id, appointment_id");
        expect(ownTestErr).toBeNull();
        expect(ownTests).toHaveLength(1);

        // INV-1: an unrelated patient sees neither order row.
        const { data: foreignOrders, error: foreignErr } = await otherClient
          .from("pharmacy_orders")
          .select("id");
        expect(foreignErr).toBeNull();
        expect(foreignOrders).toEqual([]);

        const { data: foreignTests, error: foreignTestErr } = await otherClient
          .from("lab_orders")
          .select("id");
        expect(foreignTestErr).toBeNull();
        expect(foreignTests).toEqual([]);

        // ...and the other patient also cannot read the private bucket.
        const { data: list, error: listErr } = await otherClient.storage
          .from("clinic-files")
          .list(`lab-reports/${appointmentId}`);
        expect(listErr).toBeNull();
        expect(list).toEqual([]);

        const { error: foreignUploadErr } = await otherClient.storage
          .from("clinic-files")
          .upload(
            `lab-reports/${appointmentId}/intrusion.txt`,
            new Uint8Array([1, 2, 3]),
            { contentType: "text/plain" },
          );
        expect(foreignUploadErr).not.toBeNull();
      } finally {
        if (appointmentId) {
          await adminClient
            .from("pharmacy_orders")
            .delete()
            .eq("appointment_id", appointmentId);
          await adminClient
            .from("lab_orders")
            .delete()
            .eq("appointment_id", appointmentId);
          await adminClient
            .from("appointments")
            .delete()
            .eq("id", appointmentId);
        }
        if (slotId) {
          await adminClient.from("slots").delete().eq("id", slotId);
        }
        for (const userId of userIds) {
          await adminClient.auth.admin.deleteUser(userId);
        }
      }
    });
  },
);
