create policy template_uses_read on public.template_uses for select to authenticated using (person = (select auth.uid()));
