package com.thesis.elearning.config.datasource;

import com.zaxxer.hikari.HikariDataSource;
import java.util.Map;
import javax.sql.DataSource;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.jdbc.DataSourceProperties;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.datasource.LazyConnectionDataSourceProxy;

/**
 * Optional Primary/Replica DataSource routing.
 *
 * <p>Enabled only when {@code app.datasource.replica.enabled=true} (e.g. Docker Compose /
 * production with a MySQL follower). Wrapped in {@link LazyConnectionDataSourceProxy} so Spring
 * evaluates {@code isCurrentTransactionReadOnly()} after entering {@code @Transactional} and
 * before borrowing a physical connection.
 */
@Configuration
@ConditionalOnProperty(name = "app.datasource.replica.enabled", havingValue = "true")
public class ReadWriteDataSourceConfig {

    @Bean
    @ConfigurationProperties("spring.datasource")
    public DataSourceProperties primaryDataSourceProperties() {
        return new DataSourceProperties();
    }

    @Bean
    @ConfigurationProperties("app.datasource.replica")
    public DataSourceProperties replicaDataSourceProperties() {
        return new DataSourceProperties();
    }

    @Bean(name = "primaryDataSource")
    public DataSource primaryDataSource(
            @Qualifier("primaryDataSourceProperties") final DataSourceProperties props) {
        return props.initializeDataSourceBuilder().type(HikariDataSource.class).build();
    }

    @Bean(name = "replicaDataSource")
    public DataSource replicaDataSource(
            @Qualifier("replicaDataSourceProperties") final DataSourceProperties props) {
        final HikariDataSource ds =
                props.initializeDataSourceBuilder().type(HikariDataSource.class).build();
        ds.setReadOnly(true);
        return ds;
    }

    @Bean
    @Primary
    public DataSource routingDataSource(
            @Qualifier("primaryDataSource") final DataSource primary,
            @Qualifier("replicaDataSource") final DataSource replica) {
        final ReadWriteRoutingDataSource routing = new ReadWriteRoutingDataSource();
        routing.setTargetDataSources(
                Map.of(
                        ReadWriteRoutingDataSource.PRIMARY, primary,
                        ReadWriteRoutingDataSource.REPLICA, replica));
        routing.setDefaultTargetDataSource(primary);
        routing.afterPropertiesSet();
        return new LazyConnectionDataSourceProxy(routing);
    }
}
