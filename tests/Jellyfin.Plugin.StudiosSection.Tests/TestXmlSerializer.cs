using System.Collections.Concurrent;
using System.Xml;
using System.Xml.Serialization;
using MediaBrowser.Model.Serialization;

namespace Jellyfin.Plugin.StudiosSection.Tests;

/// <summary>
/// Same behavior as the XML serializer of the Jellyfin server (MyXmlSerializer): a plain XmlSerializer.
/// </summary>
public sealed class TestXmlSerializer : IXmlSerializer
{
    private static readonly ConcurrentDictionary<Type, XmlSerializer> s_serializers = new();

    private static XmlSerializer Get(Type type) => s_serializers.GetOrAdd(type, t => new XmlSerializer(t));

    public object? DeserializeFromStream(Type type, Stream stream)
    {
        using var reader = XmlReader.Create(stream);
        return Get(type).Deserialize(reader);
    }

    public void SerializeToStream(object obj, Stream stream)
    {
        using var writer = new XmlTextWriter(stream, null) { Formatting = Formatting.Indented };
        Get(obj.GetType()).Serialize(writer, obj);
    }

    public void SerializeToFile(object obj, string file)
    {
        using var stream = new FileStream(file, FileMode.Create, FileAccess.Write);
        SerializeToStream(obj, stream);
    }

    public object? DeserializeFromFile(Type type, string file)
    {
        using var stream = File.OpenRead(file);
        return DeserializeFromStream(type, stream);
    }

    public object? DeserializeFromBytes(Type type, byte[] buffer)
    {
        using var stream = new MemoryStream(buffer, 0, buffer.Length, false, true);
        return DeserializeFromStream(type, stream);
    }
}
