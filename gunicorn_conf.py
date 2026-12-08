import os
bind = '0.0.0.0:' + os.environ.get('PORT', '10000')
workers = 1
threads = 4
timeout = 30
accesslog = '-'
errorlog = '-'

# Log the path only: OAuth callback query strings contain temporary credentials.
access_log_format = '%(h)s %(l)s %(u)s %(t)s "%(m)s %(U)s %(H)s" %(s)s %(b)s'
