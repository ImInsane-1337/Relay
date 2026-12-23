using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Layout;
using Avalonia.Media;
using Avalonia.Media.Imaging;
using Avalonia.Themes.Fluent;
using QRCoder;
using System.Diagnostics;

class Launcher : Application
{
    [STAThread]
    static void Main(string[] args) =>
        AppBuilder.Configure<Launcher>().UsePlatformDetect().StartWithClassicDesktopLifetime(args);

    public override void Initialize() => Styles.Add(new FluentTheme());

    public override void OnFrameworkInitializationCompleted()
    {
        if (ApplicationLifetime is IClassicDesktopStyleApplicationLifetime desktop)
        {
            var panel = new StackPanel { Margin = new Thickness(26), Spacing = 14 };
            desktop.MainWindow = new Window { Title = "Relay", Width = 440, Height = 590, Content = panel,
                CanResize = false, WindowStartupLocation = WindowStartupLocation.CenterScreen };
            panel.Children.Add(new TextBlock { Text = "Relay", FontSize = 32, FontWeight = FontWeight.Bold });
            try
            {
                var host = new RelayHost(desktop.Args ?? []);
                Task.Run(() => host.App.StartAsync()).GetAwaiter().GetResult();
                desktop.Exit += (_, _) => Task.Run(() => host.App.StopAsync()).GetAwaiter().GetResult();
                var addresses = new ComboBox { ItemsSource = host.Links.Select(l => new Uri(l).Authority).ToArray(),
                    SelectedIndex = 0, HorizontalAlignment = HorizontalAlignment.Stretch };
                var qr = new Image { Width = 200, Height = 200 };
                var link = new TextBox { IsReadOnly = true };
                void Update()
                {
                    link.Text = host.Links[Math.Max(0, addresses.SelectedIndex)];
                    var bytes = PngByteQRCodeHelper.GetQRCode(link.Text, QRCodeGenerator.ECCLevel.M, 8);
                    using var stream = new MemoryStream(bytes);
                    var previous = qr.Source as Bitmap;
                    qr.Source = new Bitmap(stream);
                    previous?.Dispose();
                }
                addresses.SelectionChanged += (_, _) => Update();
                Update();
                panel.Children.Add(new TextBlock { Text = "Подключитесь к той же сети Wi-Fi и отсканируйте код. Данные передаются без шифрования.",
                    TextWrapping = TextWrapping.Wrap });
                panel.Children.Add(addresses);
                panel.Children.Add(qr);
                var open = new Button { Content = "Открыть Relay в браузере", HorizontalAlignment = HorizontalAlignment.Stretch };
                open.Click += (_, _) => Process.Start(new ProcessStartInfo(host.Links.Last()) { UseShellExecute = true });
                panel.Children.Add(open);
                panel.Children.Add(link);
                panel.Children.Add(new TextBlock { Text = "Оставьте окно открытым до конца передачи." });
            }
            catch (Exception ex)
            {
                panel.Children.Add(new TextBlock { Text = ex.GetBaseException().Message, TextWrapping = TextWrapping.Wrap });
            }
        }
        base.OnFrameworkInitializationCompleted();
    }
}
