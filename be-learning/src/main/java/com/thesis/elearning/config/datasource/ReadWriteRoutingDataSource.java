package com.thesis.elearning.config.datasource;

import org.springframework.jdbc.datasource.lookup.AbstractRoutingDataSource;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Routes {@code @Transactional(readOnly = true)} transactions to the MySQL Read Replica and
 * read-write transactions to the Primary (DDIA Ch. 5: Leader-Follower Replication).
 */
public class ReadWriteRoutingDataSource extends AbstractRoutingDataSource {

    public static final String PRIMARY = "PRIMARY";
    public static final String REPLICA = "REPLICA";

    @Override
    protected Object determineCurrentLookupKey() {
        return TransactionSynchronizationManager.isCurrentTransactionReadOnly() ? REPLICA : PRIMARY;
    }
}
