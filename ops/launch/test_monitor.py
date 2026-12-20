import unittest
from rules import transitions,evaluate
from dashboard import rate
from datetime import datetime,timezone
class AlertTests(unittest.TestCase):
    def test_missing_data_does_not_recover(self):
        at='2026-12-20T00:00:00+00:00'
        def tick(b,state):
            return transitions({'heartbeat':{'bad':b,'severity':'Coverage','message':'Heartbeat'}},state,at)
        state,events=tick(True,{})
        self.assertEqual(events,[])
        state,events=tick(True,state)
        self.assertEqual(events[0]['status'],'Opened')
        state,events=tick(None,state)
        self.assertTrue(state['heartbeat']['opened'])
        state,events=tick(False,state)
        self.assertEqual(events[0]['status'],'Recovered')
    def test_low_volume_and_null_baselines(self):
        d={'requests':4,'errors':1,'p95':3000,'health_ok':0,'deletion_ticks':1,'deck_ticks':1}
        checks=evaluate({'at':datetime.now(timezone.utc).isoformat(),'sources':{'runtime':{'data':d}}})
        self.assertFalse(checks['server_errors']['bad'])
        self.assertTrue(checks['heartbeat']['bad'])
        self.assertIsNone(checks['ai_capacity']['bad'])
        self.assertEqual(rate(0,0),'—')
    def test_repeated_failure_does_not_notify_twice(self):
        previous={};events=[]
        for i in range(5):
            previous,new=transitions({'a':{'bad':True,'message':'Issue','severity':'Warning'}},previous,str(i))
            events.extend(new)
        self.assertEqual(len(events),1)

if __name__=='__main__':unittest.main()
