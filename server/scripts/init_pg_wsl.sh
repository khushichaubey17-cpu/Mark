#!/bin/bash
set -e

sed -i "s/port = 5432/port = 5433/" /etc/postgresql/18/main/postgresql.conf
sed -i "s/#listen_addresses = 'localhost'/listen_addresses = '*'/" /etc/postgresql/18/main/postgresql.conf
echo "host all all 0.0.0.0/0 trust" >> /etc/postgresql/18/main/pg_hba.conf
echo "host all all 127.0.0.1/32 trust" >> /etc/postgresql/18/main/pg_hba.conf
echo "host all all all trust" >> /etc/postgresql/18/main/pg_hba.conf

su - postgres -c "/usr/lib/postgresql/18/bin/pg_ctl -D /var/lib/postgresql/18/main -l /var/log/postgresql/pg.log restart" || su - postgres -c "/usr/lib/postgresql/18/bin/pg_ctl -D /var/lib/postgresql/18/main -l /var/log/postgresql/pg.log start"

su - postgres -c "psql -p 5433 -c \"CREATE USER dudeai WITH SUPERUSER PASSWORD 'dudeai';\"" || true
su - postgres -c "psql -p 5433 -c \"CREATE DATABASE dudeai OWNER dudeai;\"" || true

echo "Postgres running on 5433"
