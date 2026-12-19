CREATE INDEX "email_throttle_updated_at_idx" ON "email_throttle" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "session_expires_at_idx" ON "session" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "session_admin_account_id_idx" ON "session" USING btree ("admin_account_id");--> statement-breakpoint
CREATE INDEX "source_throttle_window_start_idx" ON "source_throttle" USING btree ("window_start");