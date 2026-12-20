-- Reuse the existing production checker and its Vault-held authentication.
-- The hosted collector uses a compare-and-swap checkpoint to avoid duplicate transitions.
select cron.schedule('rezlee-hosted-launch-report','5,20,35,50 * * * *',
 replace(command,'/api/ops/health','/api/launch_sample'))
from cron.job where jobname='rezlee-launch-health' and position('/api/ops/health' in command)>0;
