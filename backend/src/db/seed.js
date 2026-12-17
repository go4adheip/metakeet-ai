import bcrypt from "bcryptjs";
import { pool } from "./pool.js";
import { createDemoSeedPayload } from "../services/demoStore.js";

async function seedDatabase() {
  if (!pool) {
    console.error("DATABASE_URL is not configured in backend/.env");
    process.exit(1);
  }

  const seed = createDemoSeedPayload();
  const passwordHash = await bcrypt.hash("MetakeetDemo@2026", 10);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // 1. Company
    await client.query(
      `INSERT INTO companies (id, name, domain, industry, headquarters, plan_name, seats_used, seats_total, settings_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (id) DO NOTHING`,
      [
        seed.company.id,
        seed.company.name,
        seed.company.domain,
        seed.company.industry,
        seed.company.headquarters,
        seed.company.plan,
        seed.company.seatsUsed,
        seed.company.seatsTotal,
        JSON.stringify(seed.settings),
      ]
    );

    // 2. Departments
    for (const dept of seed.departments) {
      await client.query(
        `INSERT INTO departments (id, company_id, name, lead_name)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (id) DO NOTHING`,
        [dept.id, seed.company.id, dept.name, dept.lead]
      );
    }

    // 3. Users (bcrypt hashed passwords, never plain text)
    for (const user of seed.users) {
      await client.query(
        `INSERT INTO users (id, company_id, name, email, password_hash, role, title, department_name, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO NOTHING`,
        [
          user.id,
          seed.company.id,
          user.name,
          user.email,
          passwordHash,
          user.role,
          user.title,
          user.department,
          user.status,
        ]
      );
    }

    // 4. Meetings, Participants, Transcripts, Summaries
    for (const mtg of seed.meetings) {
      await client.query(
        `INSERT INTO meetings (id, company_id, department_name, title, project, meeting_date, duration_minutes, status, source, decisions_json, unresolved_issues_json, postponed_items_json)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (id) DO NOTHING`,
        [
          mtg.id,
          seed.company.id,
          mtg.department,
          mtg.title,
          mtg.project || "",
          mtg.date,
          mtg.durationMinutes,
          mtg.status,
          mtg.source,
          JSON.stringify(mtg.decisions || []),
          JSON.stringify(mtg.unresolvedIssues || []),
          JSON.stringify(mtg.postponedItems || []),
        ]
      );

      for (let i = 0; i < (mtg.participants || []).length; i += 1) {
        const pName = mtg.participants[i];
        await client.query(
          `INSERT INTO meeting_participants (id, company_id, meeting_id, display_name, consent_given)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (id) DO NOTHING`,
          [`mp_${mtg.id}_${i}`, seed.company.id, mtg.id, pName, true]
        );
      }

      if (mtg.transcriptPreview?.length) {
        await client.query(
          `INSERT INTO transcripts (id, company_id, meeting_id, language, provider, segments_json, full_text)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (meeting_id) DO NOTHING`,
          [
            `tr_${mtg.id}`,
            seed.company.id,
            mtg.id,
            "en-IN",
            "demo-simulation",
            JSON.stringify(mtg.transcriptPreview),
            mtg.transcriptPreview.map((s) => `${s.speaker}: ${s.text}`).join("\n"),
          ]
        );
      }

      if (mtg.summary) {
        await client.query(
          `INSERT INTO meeting_summaries (id, company_id, meeting_id, summary_json)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (meeting_id) DO NOTHING`,
          [`sum_${mtg.id}`, seed.company.id, mtg.id, JSON.stringify(mtg.summary)]
        );
      }
    }

    // 5. Action Items
    for (const task of seed.actionItems) {
      await client.query(
        `INSERT INTO action_items (id, company_id, meeting_id, meeting_title, assignee_name, department_name, title, description, deadline_at, deadline_label, priority, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (id) DO NOTHING`,
        [
          task.id,
          seed.company.id,
          task.meetingId || null,
          task.meetingTitle,
          task.assignee,
          task.department,
          task.title,
          task.description,
          task.deadline,
          task.deadlineLabel,
          task.priority,
          task.status,
        ]
      );
    }

    // 6. Email Drafts
    for (const draft of seed.emailDrafts) {
      await client.query(
        `INSERT INTO email_drafts (id, company_id, meeting_id, meeting_title, subject, body, recipients_json, status, provider)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO NOTHING`,
        [
          draft.id,
          seed.company.id,
          draft.meetingId || null,
          draft.meetingTitle,
          draft.subject,
          draft.body,
          JSON.stringify(draft.recipients),
          draft.status,
          draft.provider,
        ]
      );
    }

    // 7. Integrations
    for (const integ of seed.integrations) {
      await client.query(
        `INSERT INTO integrations (id, company_id, provider_key, name, category, status)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (company_id, provider_key) DO NOTHING`,
        [
          `${seed.company.id}_${integ.id}`,
          seed.company.id,
          integ.id,
          integ.name,
          integ.category,
          integ.status,
        ]
      );
    }

    // 8. Subscription
    await client.query(
      `INSERT INTO subscriptions (id, company_id, plan_id, plan_name, price_per_user_inr, seats_purchased, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (company_id) DO NOTHING`,
      [
        `sub_${seed.company.id}`,
        seed.company.id,
        "plan_pro",
        "Pro Plan",
        199,
        seed.company.seatsTotal,
        "proposed_demo",
      ]
    );

    // 9. Audit Logs
    for (const log of seed.auditLogs) {
      await client.query(
        `INSERT INTO audit_logs (id, company_id, actor_name, actor_role, action, target, detail, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO NOTHING`,
        [
          log.id,
          seed.company.id,
          log.actor,
          log.role,
          log.action,
          log.target,
          log.detail,
          log.timestamp,
        ]
      );
    }

    await client.query("COMMIT");
    console.log("PostgreSQL seed completed successfully.");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seedDatabase().catch((err) => {
  console.error("Seed failed:", err.message);
  process.exit(1);
});
