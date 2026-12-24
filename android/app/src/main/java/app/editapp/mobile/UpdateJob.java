package app.editapp.mobile;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** Runs in the background: looks for a new version, or installs one that's waiting. */
public class UpdateJob extends JobService {
    @Override
    public boolean onStartJob(JobParameters p) {
        if (!Updater.auto(this)) return false;
        if (p.getJobId() == Updater.INSTALL) { Updater.installQuietly(this); return false; }
        Updater.look(this, false, e -> { Updater.installQuietly(this); jobFinished(p, false); });
        return true;
    }
    @Override
    public boolean onStopJob(JobParameters p) { return true; }
}
