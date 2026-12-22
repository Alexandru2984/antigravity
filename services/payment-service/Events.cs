using System.Text.Json;
using Confluent.Kafka;

namespace PaymentService;

public interface IEvents
{
    Task Publish(string topic, string key, object payload, CancellationToken cancel);
}

public sealed class KafkaEvents(Settings settings) : IEvents, IDisposable
{
    private readonly IProducer<string, string> _producer = new ProducerBuilder<string, string>(new ProducerConfig
    {
        BootstrapServers = settings.KafkaBrokers,
        Acks = Acks.All,
        EnableIdempotence = true,
        LingerMs = 0,
        MessageTimeoutMs = 5000,
    }).Build();

    public Task Publish(string topic, string key, object payload, CancellationToken cancel) =>
        _producer.ProduceAsync(
            topic,
            new Message<string, string> { Key = key, Value = JsonSerializer.Serialize(payload, Json.Options) },
            cancel);

    public void Dispose() => _producer.Dispose();
}
